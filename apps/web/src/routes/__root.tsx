import Devtools from "@/components/devtools";
import Navbar from "@/components/navbar/navbar";
import TailwindIndicator from "@/components/tailwind-indicator";
import { Button, buttonVariants } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { m } from "@/i18n/messages";
import { getLocale } from "@/i18n/runtime";
import { env } from "@/lib/env/client";
import { defineHead, siteDescription } from "@/lib/meta";
import {
  artistsQuery,
  currentAccountQuery,
  filterDataQuery,
  selectedArtistsQuery,
} from "@/lib/queries/core";
import { noticeQuery } from "@/lib/queries/notice";
import { unreadNotificationsQuery } from "@/lib/queries/notifications";
import { systemStatusQuery } from "@/lib/queries/system";
import { ThemeProvider } from "@/providers/theme-provider";
import halvar from "@/styles/fonts/HalvarBreit-Bd.woff2?url";
import dmSans from "@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2?url";
import { IconFileUnknown, IconRefresh } from "@tabler/icons-react";
import { noop } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  HeadContent,
  Link,
  Scripts,
} from "@tanstack/react-router";
import React from "react";
import appCss from "../styles/tailwind.css?url";

interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  staleTime: Infinity,
  loader: async ({ context }) => {
    // only a signed-in viewer has a bell to count unread notifications for
    void context.queryClient
      .query(currentAccountQuery)
      .then(
        (account) =>
          account && context.queryClient.query(unreadNotificationsQuery),
      )
      .catch(noop);
    void context.queryClient.query(artistsQuery).catch(noop);
    void context.queryClient.query(filterDataQuery).catch(noop);
    void context.queryClient.query(noticeQuery).catch(noop);
    void context.queryClient.query(systemStatusQuery).catch(noop);

    await context.queryClient.query({
      ...selectedArtistsQuery,
      staleTime: "static",
    });
  },
  shellComponent: ShellComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
  head: () =>
    defineHead({
      extra: [{ type: "meta", props: { charSet: "utf-8" } }],
      viewport: "width=device-width, initial-scale=1",
      title: env.VITE_APP_NAME,
      description: siteDescription,
      keywords: [
        "kpop",
        "korea",
        "modhaus",
        "모드하우스",
        "cosmo",
        "objekt",
        "como",
        "gravity",
        "tripleS",
        "트리플에스",
        "artms",
        "artemis",
        "아르테미스",
        "아르테미스 스트래티지",
        "odd eye circle",
        "오드아이써클",
        "loona",
        "이달의 소녀",
        "idntt",
      ],
      themeColor: {
        light: "#ffffff",
        dark: "#09090b",
      },
      links: [
        // mirrored objekt images
        {
          rel: "preconnect",
          href: env.VITE_CDN_URL,
        },
        // objekt images
        {
          rel: "preconnect",
          href: "https://imagedelivery.net",
        },
        // objekt sidebars
        {
          rel: "preconnect",
          href: "https://resources.cosmo.fans",
        },
        // member/artist images
        {
          rel: "preconnect",
          href: "https://static.cosmo.fans",
        },
        {
          rel: "preload",
          href: halvar,
          as: "font",
          type: "font/woff2",
          crossOrigin: "anonymous",
        },
        {
          rel: "preload",
          href: dmSans,
          as: "font",
          type: "font/woff2",
          crossOrigin: "anonymous",
        },
        {
          rel: "stylesheet",
          href: appCss,
        },
        {
          rel: "apple-touch-icon",
          sizes: "180x180",
          href: "/apple-touch-icon.png",
        },
        {
          rel: "icon",
          type: "image/png",
          sizes: "32x32",
          href: "/favicon-32x32.png",
        },
        {
          rel: "icon",
          type: "image/png",
          sizes: "16x16",
          href: "/favicon-16x16.png",
        },
        { rel: "manifest", href: "/site.webmanifest", color: "#09090b" },
        { rel: "icon", href: "/favicon.ico" },
      ],
    }),
  // umami analytics
  scripts: () =>
    env.VITE_UMAMI_ID && env.VITE_UMAMI_SCRIPT_URL
      ? [
          {
            src: env.VITE_UMAMI_SCRIPT_URL,
            defer: true,
            integrity: env.VITE_UMAMI_SCRIPT_INTEGRITY,
            // integrity is only checked on a CORS request
            crossOrigin: "anonymous",
            "data-website-id": env.VITE_UMAMI_ID,
          },
        ]
      : [],
});

function ShellComponent({ children }: { children: React.ReactNode }) {
  return (
    <html lang={getLocale()} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="relative overflow-y-scroll bg-background text-foreground antialiased">
        <ThemeProvider defaultTheme="dark">
          <TooltipProvider>
            <div className="relative flex flex-col">
              <Navbar />

              {/* content */}
              <div className="flex min-w-full flex-col text-foreground">
                {children}
              </div>
            </div>
          </TooltipProvider>

          <Toaster />
          <TailwindIndicator />
        </ThemeProvider>

        <Devtools />
        <Scripts />
      </body>
    </html>
  );
}

function NotFoundComponent() {
  return (
    <div className="flex w-full flex-col items-center justify-center gap-2 py-12">
      <IconFileUnknown className="h-24 w-24" />
      <p className="text-center text-sm font-semibold">
        {m.error_page_not_found()}
      </p>
      <Link to="/" className={buttonVariants({ variant: "outline" })}>
        {m.delete_account_back_home()}
      </Link>
    </div>
  );
}

function ErrorComponent() {
  return (
    <main className="flex h-dvh w-full flex-col items-center justify-center gap-1.5">
      <h2 className="text-lg font-semibold">{m.error_something_wrong()}</h2>
      <p className="text-center text-sm">
        {m.error_something_wrong_description({ appName: env.VITE_APP_NAME })}
      </p>
      <Button variant="outline" onClick={() => window.location.reload()}>
        <IconRefresh className="mr-2" />
        <span>{m.error_reload()}</span>
      </Button>
    </main>
  );
}
