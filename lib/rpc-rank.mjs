// Pure ranking for the RPC endpoint pool. No network, so the order a request takes is testable.
//
// An endpoint that answered recently is trusted in proportion to how fast it was. One that answered
// with 429, 5xx or a timeout is put on ice for a short while, so the next request does not wait on it
// again. Unknown endpoints come first, because nothing has proved them slow yet.

export function hostOf(url) {
  try {
    const u = new URL(url);
    return u.host;
  } catch {
    return String(url);
  }
}

// An endpoint nothing has timed yet is assumed to be middling. High enough that a proven fast node
// keeps its place, low enough that a proven slow one does not block discovery.
export const DEFAULT_EWMA_MS = 150;

export function rankEndpoints(endpoints = [], state = {}, now = Date.now()) {
  const rows = endpoints.map((e, index) => {
    const s = state[e.url] || {};
    return {
      ...e,
      index,
      down: Boolean(s.downUntil && s.downUntil > now),
      downFor: s.downUntil && s.downUntil > now ? s.downUntil - now : 0,
      ewma: Number.isFinite(s.ewma) ? s.ewma : null,
      fails: Number(s.fails || 0),
    };
  });
  const healthy = rows.filter((r) => !r.down);
  const cooling = rows.filter((r) => r.down).sort((a, b) => a.downFor - b.downFor);
  healthy.sort((a, b) => {
    const av = a.ewma === null ? DEFAULT_EWMA_MS : a.ewma;
    const bv = b.ewma === null ? DEFAULT_EWMA_MS : b.ewma;
    if (av !== bv) return av - bv;
    return a.index - b.index;
  });
  return [...healthy, ...cooling];
}

export function recordSuccess(state, url, ms, now = Date.now()) {
  const prev = state[url] || {};
  const ewma = Number.isFinite(prev.ewma) ? prev.ewma * 0.7 + ms * 0.3 : ms;
  state[url] = { ewma, fails: 0, downUntil: 0, lastOk: now };
  return state;
}

export function recordFailure(state, url, status, now = Date.now()) {
  const prev = state[url] || {};
  const fails = Number(prev.fails || 0) + 1;
  // 429 is a rate limit, not a broken node: park it longer than a hard error.
  const coolMs = status === 429 ? 45_000 : status === 0 ? 20_000 : 15_000;
  state[url] = {
    ...prev,
    fails,
    downUntil: now + coolMs,
    lastFail: now,
    lastStatus: status,
  };
  return state;
}
