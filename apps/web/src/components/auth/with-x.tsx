import { m } from "@/i18n/messages";
import { authClient } from "@/lib/client/auth";
import { track } from "@/lib/utils";
import { IconBrandX } from "@tabler/icons-react";
import { useTransition } from "react";
import { Button } from "../ui/button";

type Props = {
  callbackURL?: string;
};

export default function SignInWithX({ callbackURL }: Props) {
  const [isPending, startTransition] = useTransition();

  function handleRedirect() {
    startTransition(async () => {
      await authClient.signIn.social({
        provider: "twitter",
        callbackURL,
        errorCallbackURL: "/auth/error",
        fetchOptions: {
          onSuccess: () => {
            track("sign-in");
          },
        },
      });
    });
  }

  return (
    <Button className="w-fit" variant="x" onClick={handleRedirect} disabled={isPending}>
      <IconBrandX className="size-5" />
      <span>{m.auth_sign_in_with_x()}</span>
    </Button>
  );
}
