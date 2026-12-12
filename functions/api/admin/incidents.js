// Admin incident API. Protect /api/admin/* with Cloudflare Access.
// The public endpoint is read-only; this endpoint is the only write path.
import { loadStatus } from "../../_lib/status-data.js";
import { recoveryTime } from "../../_lib/incident-sync.js";
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  },
});

const VALID_STATUSES = new Set([
  "investigating", "identified", "monitoring", "resolved", "maintenance",
]);

// If the affected service is down right now, the incident starts when monitoring saw it go down,
// not when it was published. Returns unix seconds, or null to use "now".
// Not used for maintenance (planned), resolved (retrospective) or "Multiple services".
async function detectedStart(env, service, status, now) {
  if (service === "Multiple services" || status === "maintenance" || status === "resolved") return null;
  try {
    const { body } = await loadStatus(env);
    const outage = (body?.outages || []).find((o) => o.name === service && o.ongoing);
    const start = Number(outage?.start);
    return Number.isFinite(start) && start > 0 && start <= now ? start : null;
  } catch {
    return null;
  }
}

// When resolving, use the moment monitoring saw the service come back up (if it has), not "now".
async function resolvedAt(env, incidentId, service, now) {
  try {
    const span = await env.DB.prepare(
      "SELECT MIN(created_at) AS first_at, MAX(created_at) AS last_at FROM incident_updates WHERE incident_id = ?"
    ).bind(incidentId).first();
    const { body } = await loadStatus(env);
    return recoveryTime(body?.outages, service, span?.first_at, span?.last_at, now);
  } catch {
    return null;
  }
}

function validateUntil(value) {
  if (value == null || value === "") return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error("Invalid maintenance end time.");
  return Math.floor(ms / 1000);
}

async function listIncidents(db) {
  const { results: rows } = await db.prepare(
    "SELECT id, title, service, created_at FROM incidents ORDER BY created_at DESC"
  ).all();
  const { results: updates } = await db.prepare(
    `SELECT incident_id, status, message, created_at, until_at
     FROM incident_updates ORDER BY created_at ASC`
  ).all();

  const grouped = new Map();
  for (const u of updates) {
    if (!grouped.has(u.incident_id)) grouped.set(u.incident_id, []);
    grouped.get(u.incident_id).push({
      status: u.status,
      message: u.message,
      at: u.created_at,
      ...(u.until_at != null ? { until: u.until_at } : {}),
    });
  }
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    service: r.service,
    updates: grouped.get(r.id) || [],
  }));
}

export async function onRequestGet({ env }) {
  try {
    return json(await listIncidents(env.DB));
  } catch (error) {
    console.error("Admin incident list failed:", String(error?.message || error));
    return json({ error: "Could not load incidents." }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const action = String(body.action || "");

    if (action === "delete") {
      const id = String(body.id || "").trim();
      if (!id) return json({ error: "Incident ID is required." }, 400);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM incident_updates WHERE incident_id = ?").bind(id),
        env.DB.prepare("DELETE FROM incidents WHERE id = ?").bind(id),
      ]);
      return json({ success: true });
    }

    const status = String(body.status || "");
    const message = String(body.message || "").trim();

    if (!VALID_STATUSES.has(status)) return json({ error: "Choose a valid incident status." }, 400);
    if (!message) return json({ error: "A public message is required." }, 400);
    if (message.length > 2000) return json({ error: "Message must be 2,000 characters or fewer." }, 400);

    const now = Math.floor(Date.now() / 1000);
    const untilAt = validateUntil(body.until);

    if (action === "create") {
      const title = String(body.title || "").trim();
      const service = String(body.service || "").trim();
      if (!title || !service) return json({ error: "Title and affected service are required." }, 400);
      if (title.length > 120 || service.length > 120) return json({ error: "Title and service must be 120 characters or fewer." }, 400);

      const incidentId = crypto.randomUUID();
      const updateId = crypto.randomUUID();
      const startedAt = (await detectedStart(env, service, status, now)) ?? now;
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO incidents (id, title, service, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        ).bind(incidentId, title, service, startedAt, now),
        env.DB.prepare(
          `INSERT INTO incident_updates (id, incident_id, status, message, created_at, until_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(updateId, incidentId, status, message, startedAt, untilAt),
      ]);
      return json({ success: true, id: incidentId }, 201);
    }

    if (action === "update") {
      const id = String(body.id || "").trim();
      if (!id) return json({ error: "Incident ID is required." }, 400);
      const found = await env.DB.prepare("SELECT id, service FROM incidents WHERE id = ?").bind(id).first();
      if (!found) return json({ error: "Incident not found." }, 404);
      const at = status === "resolved" ? (await resolvedAt(env, id, found.service, now)) ?? now : now;

      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO incident_updates (id, incident_id, status, message, created_at, until_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(crypto.randomUUID(), id, status, message, at, untilAt),
        env.DB.prepare("UPDATE incidents SET updated_at = ? WHERE id = ?").bind(now, id),
      ]);
      return json({ success: true });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    const message = String(error?.message || error);
    console.error("Incident write failed:", message);
    return json({ error: message.includes("Invalid maintenance") ? message : "Could not save the incident." }, 500);
  }
}
