import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { m } from "@/i18n/messages";
import { env } from "@/lib/env/client";
import { defineHead } from "@/lib/meta";
import { EMAIL_REQUIRED_ERROR } from "@/lib/universal/auth";
import { IconLinkOff, IconUserExclamation } from "@tabler/icons-react";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import * as z from "zod";

const flowSchema = z.enum(["sign-in", "link", "verify-email", "reset-password"]);
type Flow = z.infer<typeof flowSchema>;

/**
 * Where Better Auth sends an OAuth sign-in or account link that it refused, with the reason in
 * `error`. Account linking adds `flow=link`.
 * Emailed links that can't be used end here too. A verification or email change link comes with
 * `flow=verify-email` whether it worked or not, so one without an `error` goes on to the home page.
 */
export const Route = createFileRoute("/auth/error")({
  validateSearch: z.object({
    error: z.string().optional(),
    flow: flowSchema.default("sign-in").catch("sign-in"),
  }),
  beforeLoad: ({ search }) => {
    if (search.flow === "verify-email" && search.error === undefined) {
      throw redirect({ to: "/" });
    }
  },
  head: ({ match }) =>
    defineHead({
      title: errorTitle(match.search.flow),
      canonical: "/auth/error",
      denyRobots: true,
    }),
  component: RouteComponent,
});

function RouteComponent() {
  const { error, flow } = Route.useSearch();

  return (
    <main className="container flex flex-col py-6 md:py-12">
      <Empty className="mx-auto w-full max-w-md p-8">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            {isEmailedLink(flow) ? <IconLinkOff /> : <IconUserExclamation />}
          </EmptyMedia>
          <EmptyTitle className="text-base">{errorTitle(flow)}</EmptyTitle>
          <EmptyDescription>{describeError(error, flow)}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Link to="/" className={buttonVariants()}>
            {m.delete_account_back_home()}
          </Link>
        </EmptyContent>
      </Empty>
    </main>
  );
}

function isEmailedLink(flow: Flow) {
  return flow === "verify-email" || flow === "reset-password";
}

function errorTitle(flow: Flow) {
  if (isEmailedLink(flow)) {
    return m.delete_account_link_invalid_title();
  }
  return flow === "link" ? m.auth_link_error_title() : m.auth_sign_in_error_title();
}

/**
 * `EMAIL_REQUIRED_ERROR` is Apollo's own code.
 * Every other case is a code Better Auth's OAuth callback redirects with.
 */
function describeError(error: string | undefined, flow: Flow) {
  if (flow === "verify-email") {
    return m.auth_verify_link_invalid_description();
  }
  if (flow === "reset-password") {
    return m.auth_reset_link_invalid_description({
      signIn: m.auth_sign_in(),
      forgotPassword: m.auth_forgot_password(),
    });
  }

  const appName = env.VITE_APP_NAME;
  switch (error) {
    case EMAIL_REQUIRED_ERROR:
      return m.auth_sign_in_error_email_required();
    // the provider returned no email (Discord)
    case "email_not_found":
      return m.auth_sign_in_error_email_not_found();
    case "BANNED_USER":
      return m.auth_error_banned();
    // another user holds the provider's email, and Better Auth won't link the two on sign-in
    case "account_not_linked":
      return m.auth_sign_in_error_account_not_linked({
        appName,
        section: m.account_section_sign_in(),
      });
    // the OAuth state expired, was already used, or came back to a browser without its cookie
    case "state_mismatch":
    case "state_not_found":
      return m.auth_sign_in_error_expired({ appName });
    // the user declined on the provider's consent screen
    case "access_denied":
      return m.auth_sign_in_error_cancelled();
    case "account_already_linked_to_different_user":
      return m.auth_link_error_linked_elsewhere({ appName });
    // the session that started the link ended, or the provider's email is unverified
    case "unable_to_link_account":
      return flow === "link"
        ? m.auth_link_error_unable({ appName })
        : m.auth_sign_in_error_unknown();
    default:
      return flow === "link" ? m.auth_link_error_unknown() : m.auth_sign_in_error_unknown();
  }
}
