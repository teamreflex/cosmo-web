import { cacheHeaders } from "@/lib/server/cache.server";
import { db } from "@/lib/server/db";
import { baseUrl } from "@/lib/utils";
import { createFileRoute } from "@tanstack/react-router";

const pages = [
  "/",
  "/objekts/stats",
  "/events",
  "/gravity",
  "/market",
  "/market/collections",
  "/terms-privacy",
];

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      /**
       * The pages search engines should know of, which public/robots.txt points them at.
       * Single gravities are left out: opening one that isn't cached asks COSMO for it, and a
       * crawler would open them all.
       */
      GET: async () => {
        const events = await db.query.events.findMany({
          columns: { slug: true },
          orderBy: { startDate: "desc" },
        });
        const urls = [
          ...pages,
          ...events.map((event) => `/events/${encodeURIComponent(event.slug)}`),
        ].map((path) => `<url><loc>${baseUrl()}${path}</loc></url>`);

        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`,
          {
            headers: {
              "Content-Type": "application/xml",
              ...cacheHeaders({ cdn: 60 * 60, browser: 60 * 60 }),
            },
          },
        );
      },
    },
  },
});
