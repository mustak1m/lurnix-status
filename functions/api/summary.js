// GET /api/summary — one small answer for other sites (Lurnix Academy banner/footer pill):
// {
//   checkedAt, overall: "operational" | "degraded" | "outage" | "maintenance" | "unknown",
//   down: ["Video Server", ...],
//   incident: { title, service, status, message } | null
// }
// "unknown" means the check itself failed — consumers must NOT treat it as an outage.
// No monitor URLs, keys or failure details are exposed.
import { loadStatus } from "../_lib/status-data.js";
import { corsHeaders, preflight } from "../_lib/cors.js";
import { autoResolve } from "../_lib/incident-sync.js";

const json = (body, cors) => new Response(JSON.stringify(body), {
  status: 200,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=30",
    ...cors,
  },
});

// Same rule the status page uses for "open" written incidents: the newest update is not
// "resolved", and a maintenance update stops counting after its end time (or 24h if none).
function findActiveIncident(rows, now) {
  const latest = new Map(); // rows are newest-first, so the first row per incident is its latest update
  for (const row of rows) if (!latest.has(row.id)) latest.set(row.id, row);

  let best = null;
  for (const row of latest.values()) {
    if (row.status === "resolved") continue;
    if (row.status === "maintenance") {
      const endsAt = row.until_at != null ? row.until_at : row.created_at + 86400;
      if (now > endsAt) continue;
    }
    if (!best || row.created_at > best.created_at) best = row;
  }
  return best && {
    title: best.title,
    service: best.service,
    status: best.status,
    message: best.message,
  };
}

export const onRequestOptions = ({ request }) => preflight(request);

export async function onRequestGet({ request, env }) {
  const cors = corsHeaders(request);
  const now = Math.floor(Date.now() / 1000);

  let overall = "unknown";
  let down = [];
  const result = await loadStatus(env);
  if (result.body) {
    down = result.body.monitors.filter((m) => m.state === "down").map((m) => m.name);
    overall = down.length ? "outage" : "operational";
  }

  await autoResolve(env); // so a recovered incident disappears from the Academy banner too
  let incident = null;
  try {
    const { results } = await env.DB.prepare(
      `SELECT i.id, i.title, i.service,
              u.status, u.message, u.created_at, u.until_at
         FROM incidents i
         JOIN incident_updates u ON u.incident_id = i.id
        ORDER BY u.created_at DESC
        LIMIT 200`
    ).all();
    incident = findActiveIncident(results || [], now);
  } catch (error) {
    console.error("Summary incident lookup failed:", String(error?.message || error).slice(0, 200));
  }

  // A real monitor outage always wins; otherwise a written incident sets the level.
  if (incident && overall !== "outage") {
    overall = incident.status === "maintenance" ? "maintenance" : "degraded";
  }

  return json({ checkedAt: now, overall, down, incident }, cors);
}
