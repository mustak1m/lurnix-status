// Public, read-only incident feed for the status page.
// Writes from people go only through /api/admin/incidents. The one exception is autoResolve(), which
// records a Resolved update from monitoring data alone; a visitor cannot influence what it writes.
import { corsHeaders, preflight } from "../_lib/cors.js";
import { autoResolve } from "../_lib/incident-sync.js";

const json = (body, status = 200, cors = {}) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...cors,
  },
});

export const onRequestOptions = ({ request }) => preflight(request);

export async function onRequestGet({ request, env }) {
  const cors = corsHeaders(request);
  await autoResolve(env); // closes incidents whose service has come back up; writes only what monitoring says
  try {
    const { results: incidentRows } = await env.DB.prepare(
      "SELECT id, title, service FROM incidents ORDER BY created_at DESC"
    ).all();

    const { results: updateRows } = await env.DB.prepare(
      `SELECT incident_id, status, message, created_at, until_at
       FROM incident_updates ORDER BY created_at ASC`
    ).all();

    const updatesByIncident = new Map();
    for (const row of updateRows) {
      if (!updatesByIncident.has(row.incident_id)) {
        updatesByIncident.set(row.incident_id, []);
      }
      updatesByIncident.get(row.incident_id).push({
        status: row.status,
        message: row.message,
        at: row.created_at,
        ...(row.until_at != null ? { until: row.until_at } : {}),
      });
    }

    return json(incidentRows.map((row) => ({
      title: row.title,
      service: row.service,
      updates: updatesByIncident.get(row.id) || [],
    })), 200, cors);
  } catch (error) {
    console.error("Public incident feed failed:", String(error?.message || error));
    return json({ error: "Incident history is temporarily unavailable." }, 500, cors);
  }
}
