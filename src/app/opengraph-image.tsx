import { ImageResponse } from "next/og";

export const alt = "Corvo Flash | Solana Pre-Trade Gate, Definitive Flash Desk & Fill Grader";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#06080c",
          color: "#f4f5f7",
          padding: "56px 64px",
          fontFamily: "sans-serif",
          border: "2px solid #1d2636",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 10,
                backgroundColor: "#0b0f16",
                border: "2px solid #f97316",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#f97316",
                fontWeight: 800,
                fontSize: 22,
              }}
            >
              CF
            </div>
            <span style={{ fontSize: 26, fontWeight: 800, letterSpacing: "0.08em" }}>
              CORVO FLASH
            </span>
          </div>
          <span
            style={{
              fontSize: 18,
              color: "#86efac",
              border: "1px solid #22c55e",
              borderRadius: 6,
              padding: "8px 16px",
              backgroundColor: "#0b0f16",
            }}
          >
            Data by CoinGecko API
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 56, fontWeight: 800, lineHeight: 1.08 }}>
            Find. Gate. Trade. Grade Every Solana Fill.
          </div>
          <div style={{ fontSize: 26, color: "#a1adbf", lineHeight: 1.35 }}>
            Non-custodial Definitive Flash quotes, 7-rule CoinGecko risk gate, exact SPL approvals, and 1-second execution benchmarks.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #1d2636",
            paddingTop: 24,
            fontSize: 20,
            color: "#7c899e",
          }}
        >
          <span style={{ color: "#f97316", fontWeight: 700 }}>corvoflash.xyz</span>
          <span>49-Launch Cohort Study | Market &amp; Limit Orders | 1s Grader</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
