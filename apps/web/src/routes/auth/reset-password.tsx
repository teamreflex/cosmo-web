import ResetPassword from "@/components/auth/reset-password";
import { m } from "@/i18n/messages";
import { defineHead } from "@/lib/meta";
import { createFileRoute, redirect } from "@tanstack/react-router";
import * as z from "zod";

export const Route = createFileRoute("/auth/reset-password")({
  validateSearch: z.object({
    token: z.string().optional(),
    error: z.string().optional(),
  }),
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ deps: { search } }) => {
    // Better Auth sends an expired or used link here with an error in place of the token
    if (search.error) {
      throw redirect({
        to: "/auth/error",
        search: { error: search.error, flow: "reset-password" },
      });
    }
    if (!search.token) {
      throw redirect({ to: "/" });
    }

    return {
      token: search.token,
    };
  },
  component: RouteComponent,
  head: () =>
    defineHead({
      title: m.auth_reset_password(),
      canonical: "/auth/reset-password",
    }),
});

function RouteComponent() {
  const { token } = Route.useLoaderData();

  return (
    <main className="container flex flex-col py-2">
      <div className="flex w-full items-center gap-2 pb-1">
        <h1 className="font-cosmo text-3xl uppercase">{m.auth_reset_password()}</h1>
      </div>

      <div className="mx-auto w-full md:w-1/2">
        <ResetPassword token={token} />
      </div>
    </main>
  );
}
