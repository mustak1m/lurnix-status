// Extra detail for the status page (hover averages, latency chart, daily history), loaded on its own so
// /api/status stays light. Uses UptimeRobot's getMonitors with:
//   response_times_start_date / _end_date / _average  (a range can be at most 7 days, so 24h and 7d only)
//   custom_uptime_ranges                              (one uptime ratio per day)
// Cached for 5 minutes, which is how often the free plan checks. Never returns monitor URLs or keys.
import { TZ, WINDOWS, parseOffsetSec } from "./status-data.js";

const API = "https://api.uptimerobot.com/v2/getMonitors";
const CACHE_MS = 300_000;
const RETRY_MS = 60_000;
const DAYS = 90;
let cache = { at: 0, body: null, failedAt: 0 };

async function getMonitors(env, extra) {
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-cache" },
    body: new URLSearchParams({ api_key: env.UPTIMEROBOT_API_KEY, format: "json", timezone: "1", ...extra }),
  });
  const data = await res.json();
  if (data.stat !== "ok") throw new Error(data.error?.message || "UptimeRobot error");
  return data;
}

// [[unix seconds, ms], ...] oldest first. Some accounts get timestamps shifted by their timezone; undo that.
function seriesOf(m, now, offsetSec) {
  const raw = Array.isArray(m.response_times) ? m.response_times : [];
  const pts = raw
    .map((p) => [Number(p.datetime), Number(p.value)])
    .filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v) && v > 0);
  const newest = Math.max(0, ...pts.map((p) => p[0]));
  const shift = newest > now + 600 ? offsetSec : 0;
  return pts.map(([t, v]) => [t - shift, Math.round(v)]).sort((a, b) => a[0] - b[0]);
}

// Average latency per bar, using the same bar edges as /api/status so the page can match them by start time.
function barAverages(points, win, now) {
  const end = Math.ceil((now + TZ) / win.unit) * win.unit - TZ;
  const out = [];
  for (let i = win.count - 1; i >= 0; i -= 1) {
    const start = end - (i + 1) * win.unit;
    const vals = points.filter(([t]) => t >= start && t < start + win.unit).map((p) => p[1]);
    out.push({ start, ms: vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null });
  }
  return out;
}

const mean = (points) => (points.length ? Math.round(points.reduce((a, p) => a + p[1], 0) / points.length) : null);

export async function loadHistory(env) {
  const nowMs = Date.now();
  if (cache.body && nowMs - cache.at < CACHE_MS) return { body: cache.body };
  if (!env.UPTIMEROBOT_API_KEY) return { error: "not_set_up" };
  if (nowMs - cache.failedAt < RETRY_MS) return cache.body ? { body: cache.body, stale: true } : { error: "unavailable" };

  const now = Math.floor(nowMs / 1000);
  try {
    // 24h at 15-minute averages (96 points) and 7d at 2-hour averages (84 points), for all monitors at once.
    const [day, week] = await Promise.allSettled([
      getMonitors(env, {
        response_times: "1",
        response_times_start_date: String(now - 86400),
        response_times_end_date: String(now),
        response_times_average: "15",
        response_times_limit: "200",
      }),
      getMonitors(env, {
        response_times: "1",
        response_times_start_date: String(now - 7 * 86400 + 60),
        response_times_end_date: String(now),
        response_times_average: "120",
        response_times_limit: "200",
      }),
    ]);
    if (day.status !== "fulfilled" && week.status !== "fulfilled") throw day.reason;

    const base = (day.status === "fulfilled" ? day : week).value;
    const offsetSec = parseOffsetSec(base.timezone);
    const created = new Map(
      (base.monitors || []).map((m) => [m.friendly_name, Math.min((Number(m.create_datetime) || 0) - offsetSec, now)])
    );

    // One uptime ratio per day (Bangladesh days, like the bars), only for days since the earliest monitor began.
    const earliest = Math.min(now, ...created.values());
    const dayEnd = Math.ceil((now + TZ) / 86400) * 86400 - TZ;
    const days = [];
    for (let i = DAYS - 1; i >= 0; i -= 1) {
      const start = dayEnd - (i + 1) * 86400;
      days.push({ start, stop: Math.min(start + 86400, now) });
    }
    const asked = days.filter((d) => d.stop > Math.max(earliest, d.start) && d.stop > earliest);
    let ratios = null;
    if (asked.length) {
      try {
        const r = await getMonitors(env, {
          custom_uptime_ranges: asked.map((d) => `${Math.max(d.start, earliest)}_${d.stop}`).join("-"),
        });
        ratios = new Map((r.monitors || []).map((m) => [m.friendly_name, String(m.custom_uptime_ranges || "").split("-").map(Number)]));
      } catch (error) {
        console.error("UptimeRobot daily ranges failed:", String(error?.message || error).slice(0, 200));
      }
    }

    const monitors = {};
    const mapOf = (res) =>
      res.status === "fulfilled" ? new Map((res.value.monitors || []).map((m) => [m.friendly_name, m])) : new Map();
    const dayMap = mapOf(day);
    const weekMap = mapOf(week);
    for (const name of new Set([...dayMap.keys(), ...weekMap.keys()])) {
      const entry = {};
      if (dayMap.has(name)) {
        const pts = seriesOf(dayMap.get(name), now, offsetSec);
        entry["24h"] = { avgMs: mean(pts), points: pts, bars: barAverages(pts, WINDOWS["24h"], now) };
      }
      if (weekMap.has(name)) {
        const pts = seriesOf(weekMap.get(name), now, offsetSec);
        entry["7d"] = { avgMs: mean(pts), points: pts, bars: barAverages(pts, WINDOWS["7d"], now) };
      }
      if (ratios) {
        const mine = ratios.get(name) || [];
        const born = created.get(name) ?? 0;
        let k = 0;
        entry.daily = days.map((d) => {
          const isAsked = asked.includes(d);
          const value = isAsked ? mine[k++] : null;
          const known = isAsked && Number.isFinite(value) && d.stop > born;
          return { start: d.start, up: known ? Math.min(100, Math.max(0, value)) : null };
        });
      }
      monitors[name] = entry;
    }

    cache = { at: nowMs, body: { checkedAt: now, monitors }, failedAt: 0 };
    return { body: cache.body };
  } catch (error) {
    console.error("UptimeRobot history failed:", String(error?.message || error).slice(0, 200));
    cache.failedAt = nowMs; // do not hammer UptimeRobot (free plan: 10 requests/minute)
    return cache.body ? { body: cache.body, stale: true } : { error: "unavailable" };
  }
}
