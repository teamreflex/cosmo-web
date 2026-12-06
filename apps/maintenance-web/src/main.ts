/**
 * Stands in for apps/web while the site is down for maintenance.
 * It never touches a database or Redis, so it runs while everything behind the web app is stopped.
 */

const RETRY_AFTER_SECONDS = "3600";

const page = await Bun.file(new URL("./page.html", import.meta.url)).text();
const favicon = await Bun.file(
  new URL("../../web/public/favicon.ico", import.meta.url),
).bytes();

/**
 * Every page and API path answers 503 with Retry-After and no-store.
 * Browsers, crawlers and the edge cache then treat it as a temporary outage, never as real content.
 */
const outageHeaders = {
  "Retry-After": RETRY_AFTER_SECONDS,
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  routes: {
    "/health": Response.json({ status: "healthy" }),
    "/favicon.ico": new Response(favicon, {
      headers: {
        "Content-Type": "image/x-icon",
        "Cache-Control": "public, max-age=86400",
      },
    }),
    "/api/*": Response.json(
      {
        error: "maintenance",
        message:
          "Apollo is down for maintenance while COSMO completes its network migration.",
      },
      { status: 503, headers: outageHeaders },
    ),
    "/*": new Response(page, {
      status: 503,
      headers: {
        ...outageHeaders,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'",
        "Referrer-Policy": "strict-origin-when-cross-origin",
      },
    }),
  },
});
