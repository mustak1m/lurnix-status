// Shared UptimeRobot loader used by /api/status and /api/summary.
// Both endpoints share one in-memory cache, so UptimeRobot is called at most once a minute
// (the free API allows 10 requests/minute). Reads UPTIMEROBOT_API_KEY (read-only, Pages secret);
// monitor URLs and failure details never leave the server.

const API = "https://api.uptimerobot.com/v2/getMonitors";
export const TZ = 6 * 3600;          // days are counted in Bangladesh time (UTC+6)
const CACHE_MS = 60_000;      // UptimeRobot free API allows 10 requests/minute
let cache = { at: 0, body: null };

const STATE = { 0: "paused", 1: "pending", 2: "up", 8: "down", 9: "down" };

// Time windows the page can switch between. Each is split into bars.
export const WINDOWS = {
  "24h": { unit: 3600, count: 24, ratio: 0 },        // 24 hourly bars
  "7d": { unit: 6 * 3600, count: 28, ratio: 1 },     // 28 bars of 6 hours
  "30d": { unit: 86400, count: 30, ratio: 2 },       // 30 daily bars
};

function bucketsFor(win, now, created, downs) {
  // Bars end at the next boundary in Bangladesh time, so days start at midnight there.
  const end = Math.ceil((now + TZ) / win.unit) * win.unit - TZ;
  const out = [];
  for (let i = win.count - 1; i >= 0; i -= 1) {
    const start = end - (i + 1) * win.unit;
    const stop = start + win.unit;
    if (stop <= created || start >= now) { out.push(null); continue; }
    const from = Math.max(start, created), to = Math.min(stop, now);
    let down = 0;
    for (const [a, b] of downs) down += Math.max(0, Math.min(b, to) - Math.max(a, from));
    out.push({ start, down, span: Math.max(1, to - from) });
  }
  return out;
}

// UptimeRobot's v2 API reports create_datetime shifted by the account's
// timezone (e.g. 6 hours "in the future" for a GMT+6 account). Undo that, and
// never let a monitor's start be later than its first log entry or "now".
export function parseOffsetSec(tz) {
  if (typeof tz === "number") return tz * 60;
  const m = /^([+-])?(\d{1,2}):?(\d{2})?$/.exec(String(tz || "").trim());
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3] || 0) * 60) : 0;
}

function shape(monitors, offsetSec = 0) {
  const now = Math.floor(Date.now() / 1000);
  const outages = [];

  const list = monitors.map((m) => {
    const firstLog = Math.min(...(m.logs || []).map((l) => Number(l.datetime)).filter(Boolean), Infinity);
    const created = Math.min((Number(m.create_datetime) || 0) - offsetSec, firstLog, now);
    const downs = (m.logs || [])
      .filter((l) => l.type === 1)
      .map((l) => {
        const start = Number(l.datetime);
        const ongoing = Number(l.duration) <= 0 && STATE[m.status] === "down";
        const end = start + (Number(l.duration) || (ongoing ? now - start : 0));
        outages.push({ name: m.friendly_name, start, end, ongoing });
        return [start, end];
      });

    const ratios = String(m.custom_uptime_ratio || "").split("-").map(Number);
    const windows = {};
    for (const [key, win] of Object.entries(WINDOWS)) {
      windows[key] = { uptime: ratios[win.ratio], bars: bucketsFor(win, now, created, downs) };
    }
    const times = Array.isArray(m.response_times) ? m.response_times : [];
    return {
      name: m.friendly_name,
      state: STATE[m.status] || "pending",
      latestMs: times.length ? Math.round(Number(times[0].value)) : null,
      averageMs: Math.round(Number(m.average_response_time)) || null,
      windows,
    };
  });

  outages.sort((a, b) => b.start - a.start);
  return { checkedAt: now, monitors: list, outages: outages.slice(0, 20) };
}

// Returns { body } on success, { body, stale: true } if UptimeRobot failed but an older copy
// exists, or { error: "not_set_up" | "unavailable" } when there is nothing to show.
export async function loadStatus(env) {
  if (cache.body && Date.now() - cache.at < CACHE_MS) return { body: cache.body };
  if (!env.UPTIMEROBOT_API_KEY) return { error: "not_set_up" };

  const form = new URLSearchParams({
    api_key: env.UPTIMEROBOT_API_KEY,
    format: "json",
    timezone: "1",
    logs: "1",
    logs_limit: "50",
    custom_uptime_ratios: "1-7-30",
    response_times: "1",
    response_times_limit: "12",   // last hour of checks; average uses these
  });

  try {
    const response = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
      body: form,
    });
    const data = await response.json();
    if (data.stat !== "ok") throw new Error(data.error?.message || "UptimeRobot error");
    cache = { at: Date.now(), body: shape(data.monitors || [], parseOffsetSec(data.timezone)) };
    return { body: cache.body };
  } catch (error) {
    console.error("UptimeRobot fetch failed:", String(error?.message || error).slice(0, 200));
    if (cache.body) return { body: cache.body, stale: true };
    return { error: "unavailable" };
  }
}
