// GET /api/history — per-monitor latency (24h, 7d) and 90 daily uptime values for the status page's
// hover details and expandable rows. Same-origin only; nothing secret is returned.
import { loadHistory } from "../_lib/history-data.js";

const json = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60" },
});

export async function onRequestGet({ env }) {
  const result = await loadHistory(env);
  if (result.body) return json(result.stale ? { ...result.body, stale: true } : result.body, 200);
  if (result.error === "not_set_up") return json({ error: "History is not set up yet." }, 503);
  return json({ error: "History is temporarily unavailable." }, 502);
}
