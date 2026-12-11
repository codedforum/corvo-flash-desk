import "server-only";
import { createHash } from "node:crypto";
import { serverCache } from "./cache";
import { getConfig } from "./config";

export interface DeskBrainBrief {
  available: boolean;
  model: string;
  cached: boolean;
  generatedAt: string;
  headline: string;
  riskThesis: string;
  executionAction: string;
  observations: string[];
  reason?: string;
}

function cleanCopy(text: string): string {
  return text
    .replaceAll("\u2014", ", ")
    .replaceAll("\u2013", "-")
    .replaceAll("\u00b7", "/")
    .replace(/\s+\+\s+/g, " and ")
    .trim();
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return trimmed;
}

async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string
): Promise<{ ok: boolean; status: number; content: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 16_000);
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, status: res.status, content: null };
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content?.trim() ?? null;
    if (!content) return { ok: false, status: res.status, content: null };
    return { ok: true, status: res.status, content };
  } catch {
    return { ok: false, status: 502, content: null };
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiDirect(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string
): Promise<{ ok: boolean; status: number; content: string | null; model: string }> {
  // Sibling models share quota but not demand, so a busy minute on the configured
  // model should not take the whole panel down.
  const models = Array.from(
    new Set([model, "gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-flash-latest"].filter(Boolean))
  );
  const payload = JSON.stringify({
    contents: [{ parts: [{ text: `${systemPrompt}\n\nINPUT:\n${userPrompt}` }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
    },
  });
  let last: { ok: boolean; status: number; content: string | null; model: string } = {
    ok: false,
    status: 0,
    content: null,
    model,
  };
  // The panel shows a spinner while this runs, so the whole chain is bounded.
  const deadline = Date.now() + 11_000;
  for (const attemptModel of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() > deadline) return last;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 16_000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(attemptModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload,
            cache: "no-store",
            signal: controller.signal,
          }
        );
        if (!res.ok) {
          last = { ok: false, status: res.status, content: null, model: attemptModel };
          if (res.status === 503 || res.status === 429) {
            await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
            continue;
          }
          break;
        }
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
        };
        const parts = json.candidates?.[0]?.content?.parts ?? [];
        // 2.5 models can emit a reasoning part first, so join the real text parts
        const text = parts
          .filter((p) => typeof p?.text === "string" && p.text.trim().length > 0)
          .map((p) => (p.text as string).trim())
          .join("")
          .trim();
        if (!text) {
          last = { ok: false, status: res.status, content: null, model: attemptModel };
          break;
        }
        return { ok: true, status: res.status, content: text, model: attemptModel };
      } catch {
        last = { ok: false, status: 502, content: null, model: attemptModel };
      } finally {
        clearTimeout(timer);
      }
    }
  }
  return last;
}

export async function generateDeskBrainBrief(input: {
  mode: "gate" | "grade" | "autopsy";
  subject: string;
  facts: Record<string, unknown>;
}): Promise<DeskBrainBrief> {
  const cfg = getConfig();
  if (!cfg.RELAYSTATION_API_KEY && !cfg.GROQ_API_KEY && !cfg.GEMINI_API_KEY) {
    return {
      available: false,
      model: cfg.RELAYSTATION_MODEL,
      cached: false,
      generatedAt: new Date().toISOString(),
      headline: "Desk Brain disabled",
      riskThesis: "",
      executionAction: "",
      observations: [],
      reason: "No server LLM key configured.",
    };
  }

  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ mode: input.mode, subject: input.subject, facts: input.facts }))
    .digest("hex")
    .slice(0, 20);

  const systemPrompt = [
    "You are the Corvo Flash Solana execution analyst.",
    "Analyze ONLY the supplied CoinGecko onchain JSON facts. Never invent prices, tokens, or rules.",
    "Important domain glossary: verdictStatus UNLOCKED means the Corvo Flash Pre-Trade Risk Gate PASSED and unlocked the buy button (it is NEVER a tokenomics vesting or supply unlock). verdictStatus LOCKED means the buy button is disabled due to failed CoinGecko safety checks. verdictStatus SIZE_DOWN means checks passed but route quote exceeds CoinGecko reference price by >100 bps.",
    "Do not use em dashes, middle dots, or '+' as a text connector.",
    "Return strict JSON with keys: headline (max 10 words), riskThesis (2 concise sentences), executionAction (1 concrete rule-aligned sentence), observations (array of 3 short strings citing exact numbers from input).",
  ].join(" ");

  const userPrompt = JSON.stringify({
    mode: input.mode,
    subject: input.subject,
    facts: input.facts,
  });

  try {
    const cachedResult = await serverCache.getOrFetch(
      `brain:${input.mode}:${fingerprint}`,
      cfg.RELAYSTATION_CACHE_TTL_MS,
      async () => {
        const errors: string[] = [];
        let modelUsed = cfg.RELAYSTATION_MODEL;
        let content: string | null = null;

        if (cfg.RELAYSTATION_API_KEY) {
          const relayRes = await callOpenAiCompatible(
            cfg.RELAYSTATION_BASE_URL,
            cfg.RELAYSTATION_API_KEY,
            cfg.RELAYSTATION_MODEL,
            systemPrompt,
            userPrompt
          );
          if (relayRes.ok && relayRes.content) {
            content = relayRes.content;
          } else {
            errors.push(`RelayStation HTTP ${relayRes.status}`);
          }
        }

        if (!content && cfg.GROQ_API_KEY) {
          modelUsed = cfg.GROQ_MODEL;
          const groqRes = await callOpenAiCompatible(
            "https://api.groq.com/openai/v1",
            cfg.GROQ_API_KEY,
            cfg.GROQ_MODEL,
            systemPrompt,
            userPrompt
          );
          if (groqRes.ok && groqRes.content) {
            content = groqRes.content;
          } else {
            errors.push(`Groq HTTP ${groqRes.status}`);
          }
        }

        if (!content && cfg.GEMINI_API_KEY) {
          modelUsed = cfg.GEMINI_MODEL;
          const gemRes = await callGeminiDirect(
            cfg.GEMINI_API_KEY,
            cfg.GEMINI_MODEL,
            systemPrompt,
            userPrompt
          );
          if (gemRes.ok && gemRes.content) {
            content = gemRes.content;
            modelUsed = gemRes.model;
          } else {
            errors.push(`Gemini HTTP ${gemRes.status}`);
          }
        }

        if (!content) {
          throw new Error(errors.join("; ") || "All configured brain routes unavailable");
        }

        const cleaned = stripJsonFences(content);
        let parsed: {
          headline?: string;
          riskThesis?: string;
          executionAction?: string;
          observations?: string[];
        };
        try {
          parsed = JSON.parse(cleaned);
        } catch {
          parsed = {
            headline: `${input.subject} execution brief`,
            riskThesis: cleaned.slice(0, 280),
            executionAction: "Follow the published gate and execution thresholds.",
            observations: [],
          };
        }

        return {
          model: modelUsed,
          headline: cleanCopy(parsed.headline || `${input.subject} execution read`),
          riskThesis: cleanCopy(parsed.riskThesis || ""),
          executionAction: cleanCopy(parsed.executionAction || ""),
          observations: Array.isArray(parsed.observations)
            ? parsed.observations.slice(0, 4).map((o) => cleanCopy(String(o)))
            : [],
        };
      },
      { allowStaleOnError: true }
    );

    return {
      available: true,
      model: cachedResult.data.model,
      cached: cachedResult.cache.status === "HIT",
      generatedAt: cachedResult.cache.updatedAt,
      headline: cachedResult.data.headline,
      riskThesis: cachedResult.data.riskThesis,
      executionAction: cachedResult.data.executionAction,
      observations: cachedResult.data.observations,
    };
  } catch (err) {
    // Upstream provider names and status codes stay in the server log.
    console.error("[desk-brain]", err instanceof Error ? err.message : err);
    const msg = "Model route unavailable. Try again shortly.";
    return {
      available: false,
      model: cfg.RELAYSTATION_MODEL,
      cached: false,
      generatedAt: new Date().toISOString(),
      headline: "Desk Brain unavailable",
      riskThesis: "",
      executionAction: "",
      observations: [],
      reason: msg,
    };
  }
}
