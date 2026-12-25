import { m } from "@/i18n/messages";
import { env } from "@/lib/env/client";
import { IconLogin } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import ForgotPassword from "./forgot-password";
import SignUp from "./sign-up";
import SignInWithDiscord from "./with-discord";
import WithEmail from "./with-email";
import SignInWithTwitter from "./with-twitter";

type State = "sign-in" | "sign-up" | "forgot-password";

type Props = {
  /**
   * The button that opens the dialog. Defaults to the navbar's, which
   * collapses to an icon on phones.
   */
  trigger?: ReactElement;
  /**
   * The path signing in or up returns to. Defaults to the home page.
   */
  callbackURL?: string;
};

export default function SignIn({
  trigger = (
    <Button variant="ghost" size="icon" className="md:w-auto md:px-3" aria-label={m.auth_sign_in()}>
      <IconLogin className="size-6 md:hidden" />
      <span className="hidden md:inline">{m.auth_sign_in()}</span>
    </Button>
  ),
  callbackURL,
}: Props) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>("sign-in");

  function onOpenChange(openState: boolean) {
    setOpen(openState);

    if (!openState) {
      // prevents flicker due to animation
      setTimeout(() => {
        setState("sign-in");
      }, 200);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent className="w-full">
        <DialogHeader>
          <DialogTitle>{m.auth_sign_in()}</DialogTitle>
          <DialogDescription>
            {m.auth_sign_in_description({ appName: env.VITE_APP_NAME })}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-2">
          {(() => {
            switch (state) {
              case "sign-in":
                return (
                  <WithEmail
                    callbackURL={callbackURL}
                    onForgotPassword={() => setState("forgot-password")}
                    onSuccess={() => setOpen(false)}
                  />
                );
              case "sign-up":
                return (
                  <SignUp
                    callbackURL={callbackURL}
                    onCancel={() => setState("sign-in")}
                    onSuccess={() => setOpen(false)}
                  />
                );
              case "forgot-password":
                return <ForgotPassword onCancel={() => setState("sign-in")} />;
              default:
                return null;
            }
          })()}

          {state === "sign-in" && (
            <div className="contents">
              <Separator />

              <Button variant="link" onClick={() => setState("sign-up")}>
                <span>{m.auth_create_account()}</span>
              </Button>

              <Separator />

              <div className="flex flex-col items-center gap-2 lg:flex-row">
                <SignInWithDiscord callbackURL={callbackURL} />
                <SignInWithTwitter callbackURL={callbackURL} />
              </div>

              <Link
                to="/terms-privacy"
                onClick={() => setOpen(false)}
                className="pt-2 text-xs text-muted-foreground underline"
              >
                {m.terms_title()}
              </Link>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Separator() {
  return (
    <div className="my-2 flex items-center justify-center gap-1">
      <SeparatorLine />
      <span className="text-xs text-muted-foreground">{m.common_or()}</span>
      <SeparatorLine />
    </div>
  );
}

function SeparatorLine() {
  return <div className="flex h-px w-24 shrink-0 bg-border" />;
}
