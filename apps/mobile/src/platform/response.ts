// React Native's fetch polyfill has no static Response.json, which the local workspace answers with.
if (typeof Response.json !== "function") {
  Response.json = (data: unknown, init: ResponseInit = {}) => {
    const headers = new Headers(init.headers);
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    return new Response(JSON.stringify(data), { ...init, headers });
  };
}
