// GET /api/status — returns only what the status page shows: names, states, uptime and
// outage times. Monitor URLs (one contains a Supabase key) and failure details never reach
// the browser. Data comes from the shared loader in _lib/status-data.js.
import { loadStatus } from "../_lib/status-data.js";
import { corsHeaders, preflight } from "../_lib/cors.js";

const json = (body, status, cors) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=30",
    ...cors,
  },
});

export const onRequestOptions = ({ request }) => preflight(request);

export async function onRequestGet({ request, env }) {
  const cors = corsHeaders(request);
  const result = await loadStatus(env);
  if (result.body) return json(result.stale ? { ...result.body, stale: true } : result.body, 200, cors);
  if (result.error === "not_set_up") return json({ error: "Status data is not set up yet." }, 503, cors);
  return json({ error: "Status data is temporarily unavailable." }, 502, cors);
}
