import EventDialog from "@/components/admin/events/event-dialog";
import EventsGrid from "@/components/admin/events/events-grid";
import AdminNoAccess from "@/components/admin/no-access";
import { requirePermission } from "@/hooks/use-has-permission";
import { m } from "@/i18n/messages";
import { defineHead } from "@/lib/meta";
import { artistsQuery, filterDataQuery } from "@/lib/queries/core";
import { adminErasQuery, adminEventsQuery } from "@/lib/queries/events";
import { noop } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Suspense } from "react";

export const Route = createFileRoute("/admin/events")({
  staleTime: Infinity,
  beforeLoad: ({ context }) => requirePermission(context.role, [{ site: ["manage"] }]),
  notFoundComponent: AdminNoAccess,
  loader: async ({ context }) => {
    void context.queryClient.infiniteQuery(adminEventsQuery()).catch(noop);

    const [{ artists }, filterData] = await Promise.all([
      context.queryClient.query({ ...artistsQuery, staleTime: "static" }),
      context.queryClient.query({ ...filterDataQuery, staleTime: "static" }),
      context.queryClient.query({ ...adminErasQuery(), staleTime: "static" }),
    ]);

    return { artists, filterData };
  },
  head: () => defineHead({ title: m.admin_events_title(), canonical: "/admin/events" }),
  pendingComponent: PendingComponent,
  component: RouteComponent,
});

function RouteComponent() {
  return (
    <section className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h1 className="title text-xl">{m.admin_events_title()}</h1>
          <EventDialog />
        </div>

        <Suspense fallback={<div>{m.common_loading()}</div>}>
          <EventsGrid />
        </Suspense>
      </div>
    </section>
  );
}

function PendingComponent() {
  return (
    <section className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div className="h-7 w-24 animate-pulse rounded-sm bg-muted" />
          <div className="h-8 w-28 animate-pulse rounded-sm bg-muted" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-53 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      </div>
    </section>
  );
}
