// GET /api/summary — one small answer for other sites (Lurnix Academy banner/footer pill):
// {
//   checkedAt, overall: "operational" | "degraded" | "outage" | "maintenance" | "unknown",
//   down: ["Video Server", ...],                    // monitors that are down (automatic)
//   incident: Incident | null,                      // newest active incident posted from the admin panel
//   incidents: Incident[]                           // all active ones (max 3), newest first
// }
// Incident = { title, service, status, message, startedAt, updatedAt, until }  (times are unix seconds)
// "unknown" means the check itself failed — consumers must NOT treat it as an outage.
// No monitor URLs, keys or failure details are exposed.
import { loadStatus } from "../_lib/status-data.js";
import { corsHeaders, preflight } from "../_lib/cors.js";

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
// `rows` are update rows, newest first. Returns active incidents, most recently updated first.
function findActiveIncidents(rows, now) {
  const byId = new Map();
  for (const row of rows) {
    if (!byId.has(row.id)) byId.set(row.id, []);
    byId.get(row.id).push(row);
  }
  const active = [];
  for (const ups of byId.values()) {
    const latest = ups[0];
    const first = ups[ups.length - 1];
    if (latest.status === "resolved") continue;
    if (latest.status === "maintenance") {
      const endsAt = latest.until_at != null ? latest.until_at : latest.created_at + 86400;
      if (now > endsAt) continue;
    }
    active.push({
      title: latest.title,
      service: latest.service,
      status: latest.status,
      message: latest.message,
      startedAt: first.created_at,   // when it began (from monitoring if the service was down)
      updatedAt: latest.created_at,  // last update posted
      until: latest.until_at ?? null, // maintenance end, if any
    });
  }
  return active.sort((x, y) => y.updatedAt - x.updatedAt);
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

  let incidents = [];
  try {
    const { results } = await env.DB.prepare(
      `SELECT i.id, i.title, i.service,
              u.status, u.message, u.created_at, u.until_at
         FROM incidents i
         JOIN incident_updates u ON u.incident_id = i.id
        ORDER BY u.created_at DESC
        LIMIT 200`
    ).all();
    incidents = findActiveIncidents(results || [], now).slice(0, 3);
  } catch (error) {
    console.error("Summary incident lookup failed:", String(error?.message || error).slice(0, 200));
  }

  // A real monitor outage always wins; otherwise a written incident sets the level.
  const incident = incidents[0] ?? null;
  if (incident && overall !== "outage") {
    overall = incident.status === "maintenance" ? "maintenance" : "degraded";
  }

  return json({ checkedAt: now, overall, down, incident, incidents }, cors);
}
