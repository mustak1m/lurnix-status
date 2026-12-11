
function safeEqual(a, b) {
  const encoder = new TextEncoder();
  const x = encoder.encode(a);
  const y = encoder.encode(b);

  if (x.length !== y.length) return false;

  let result = 0;
  for (let i = 0; i < x.length; i++) {
    result |= x[i] ^ y[i];
  }
  return result === 0;
}

export async function onRequest(context) {
  const password = context.env.ADMIN_PASSWORD;
  const authorization = context.request.headers.get("Authorization") || "";
  const supplied = authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";

  if (!password || !supplied || !safeEqual(supplied, password)) {
    return new Response(
      JSON.stringify({ error: "Unauthorized" }),
      {
        status: 401,
        headers: { "Content-Type": "application/json" }
      }
    );
  }

  return context.next();
}
