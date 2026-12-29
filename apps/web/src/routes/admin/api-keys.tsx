import ApiKeysTable from "@/components/admin/api-keys/api-keys-table";
import CreateApiKeyDialog from "@/components/admin/api-keys/create-api-key-dialog";
import AdminNoAccess from "@/components/admin/no-access";
import { requirePermission } from "@/hooks/use-has-permission";
import { m } from "@/i18n/messages";
import { defineHead } from "@/lib/meta";
import { apiKeysQuery } from "@/lib/queries/api-keys";
import { createFileRoute } from "@tanstack/react-router";
import { Suspense } from "react";

export const Route = createFileRoute("/admin/api-keys")({
  staleTime: Infinity,
  beforeLoad: ({ context }) => requirePermission(context.role, [{ site: ["manage"] }]),
  notFoundComponent: AdminNoAccess,
  loader: async ({ context }) => {
    await context.queryClient.query({ ...apiKeysQuery, staleTime: "static" });
  },
  head: () =>
    defineHead({
      title: m.admin_api_keys_title(),
      canonical: "/admin/api-keys",
    }),
  pendingComponent: PendingComponent,
  component: RouteComponent,
});

function RouteComponent() {
  return (
    <section className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="title text-xl">{m.admin_api_keys_title()}</h1>
        <CreateApiKeyDialog />
      </div>

      <Suspense fallback={<div>{m.common_loading()}</div>}>
        <ApiKeysTable />
      </Suspense>
    </section>
  );
}

function PendingComponent() {
  return (
    <section className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between">
        <div className="h-7 w-24 animate-pulse rounded-sm bg-muted" />
        <div className="h-8 w-24 animate-pulse rounded-sm bg-muted" />
      </div>
      <div className="h-64 animate-pulse rounded-lg bg-muted" />
    </section>
  );
}
