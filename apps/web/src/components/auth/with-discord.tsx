import { useSocialSignIn } from "@/hooks/use-account";
import { m } from "@/i18n/messages";
import { IconBrandDiscordFilled } from "@tabler/icons-react";
import { Button } from "../ui/button";

type Props = {
  callbackURL?: string;
};

export default function SignInWithDiscord({ callbackURL }: Props) {
  const { mutate, isPending } = useSocialSignIn("discord", callbackURL);

  return (
    <Button className="w-fit" variant="discord" onClick={() => mutate()} disabled={isPending}>
      <IconBrandDiscordFilled className="size-5" />
      <span>{m.auth_sign_in_with_discord()}</span>
    </Button>
  );
}
