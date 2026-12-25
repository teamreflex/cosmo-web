import { env as clientEnv } from "@/lib/env/client";
import { env as serverEnv } from "@/lib/env/server";
import { baseUrl } from "@/lib/utils";
import {
  AccountDeletionEmail,
  createMailer,
  EmailChangeEmail,
  PasswordResetEmail,
  VerifyEmail,
} from "@apollo/mail";
import type { Mail, RenderConfig } from "@apollo/mail";
import { captureException } from "@sentry/bun";

const SEND_TIMEOUT_MS = 30_000;

const config = {
  appName: clientEnv.VITE_APP_NAME,
  logoUrl: `${baseUrl()}/email/logo.png`,
} satisfies RenderConfig;

const mailer = createMailer({
  appName: config.appName,
  from: serverEnv.MAIL_SES_FROM,
  region: serverEnv.MAIL_SES_REGION,
  accessKeyId: serverEnv.MAIL_SES_ACCESS_KEY,
  secretAccessKey: serverEnv.MAIL_SES_SECRET_KEY,
  endpoint: serverEnv.MAIL_SES_ENDPOINT,
});

/**
 * Send one email. An unreachable endpoint can leave the request hanging, so it is aborted after
 * SEND_TIMEOUT_MS. A failure is reported here because Better Auth only logs what its email
 * callbacks throw.
 */
async function send(mail: Mail) {
  try {
    await mailer.send(mail, { abortSignal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  } catch (error) {
    captureException(error);
    throw error;
  }
}

type EmailProps = {
  to: string;
  url: string;
  token: string;
};

/**
 * Send a verification email to the user.
 */
export async function sendVerificationEmail({ to, url }: EmailProps) {
  await send({
    to,
    subject: `Verify your ${config.appName} email`,
    body: <VerifyEmail config={config} url={url} />,
  });
}

/**
 * Ask the user, at their current address, to confirm changing it to `newEmail`.
 */
export async function sendEmailChangeConfirmation({
  to,
  url,
  newEmail,
}: EmailProps & { newEmail: string }) {
  await send({
    to,
    subject: `Confirm your new ${config.appName} email`,
    body: <EmailChangeEmail config={config} url={url} newEmail={newEmail} />,
  });
}

/**
 * Send a password reset email to the user.
 */
export async function sendPasswordResetEmail({ to, url }: EmailProps) {
  await send({
    to,
    subject: `Reset your ${config.appName} password`,
    body: <PasswordResetEmail config={config} url={url} />,
  });
}

/**
 * Send an account deletion email to the user.
 */
export async function sendAccountDeletionEmail({ to, url }: EmailProps) {
  await send({
    to,
    subject: `Confirm ${config.appName} account deletion`,
    body: <AccountDeletionEmail config={config} url={url} />,
  });
}
