// Uses monitoring (UptimeRobot) times for incident updates, so a Resolved update gets the moment
// the service actually came back up, not the moment someone clicked publish.
import { loadStatus } from "./status-data.js";

// The up time to record for a Resolved update, as unix seconds, or null (= use "now").
// It is the end of an outage of this service that:
//   - began at or before the incident began (the incident is about that outage), and
//   - ended after the incident's latest update (so the timeline stays in order), and
//   - has already ended (the service is back up).
export function recoveryTime(outages, service, firstAt, lastAt, now) {
  if (!service || service === "Multiple services") return null;
  let best = null;
  for (const o of outages || []) {
    if (o.name !== service || o.ongoing) continue;
    const start = Number(o.start);
    const end = Number(o.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (start <= firstAt + 60 && end > lastAt && end <= now && (best === null || end < best)) best = end;
  }
  return best;
}

const OPEN_STATUSES = new Set(["investigating", "identified", "monitoring"]);
let lastRun = 0;

// Closes open incidents whose service has come back up, using the exact recovery time from
// monitoring. Runs when the status page or the Academy banner asks for data, so nothing extra
// has to be set up. Skips maintenance and "Multiple services". Safe to run repeatedly:
// the Resolved update has a fixed id, so it can only be written once per incident.
export async function autoResolve(env) {
  const nowMs = Date.now();
  if (nowMs - lastRun < 30_000) return;
  lastRun = nowMs;
  try {
    const { body } = await loadStatus(env);
    if (!body?.outages?.length) return;
    const now = Math.floor(nowMs / 1000);

    const { results } = await env.DB.prepare(
      `SELECT i.id, i.service, u.status, u.created_at
         FROM incidents i
         JOIN incident_updates u ON u.incident_id = i.id
        ORDER BY u.created_at ASC`
    ).all();

    const byId = new Map();
    for (const r of results || []) {
      const cur = byId.get(r.id);
      if (!cur) byId.set(r.id, { service: r.service, first: r.created_at, last: r.created_at, status: r.status });
      else { cur.last = r.created_at; cur.status = r.status; }
    }

    const writes = [];
    for (const [id, inc] of byId) {
      if (!OPEN_STATUSES.has(inc.status)) continue;
      const at = recoveryTime(body.outages, inc.service, inc.first, inc.last, now);
      if (at === null) continue;
      writes.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO incident_updates (id, incident_id, status, message, created_at, until_at)
           VALUES (?, ?, 'resolved', ?, ?, NULL)`
        ).bind(`auto-resolved-${id}`, id, `${inc.service} is working normally again.`, at),
        env.DB.prepare("UPDATE incidents SET updated_at = ? WHERE id = ?").bind(now, id)
      );
    }
    if (writes.length) await env.DB.batch(writes);
  } catch (error) {
    console.error("Auto-resolve failed:", String(error?.message || error).slice(0, 200));
  }
}
