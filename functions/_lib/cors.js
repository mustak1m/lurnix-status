// CORS for the public, read-only status endpoints (GET only, no credentials).
// Only Lurnix Academy (and its Cloudflare previews / local dev) may read them from a browser.
// Do NOT use this on /api/admin/*.
const ALLOWED_ORIGINS = [
  /^https:\/\/lurnix-academy\.pages\.dev$/,
  /^https:\/\/[a-z0-9-]+\.lurnix-academy\.pages\.dev$/, // Cloudflare preview deployments
  /^http:\/\/localhost:4321$/,                           // Astro dev server
];

export function corsHeaders(request) {
  const headers = { Vary: "Origin" };
  const origin = request.headers.get("Origin") || "";
  if (ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, OPTIONS";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

export function preflight(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}
