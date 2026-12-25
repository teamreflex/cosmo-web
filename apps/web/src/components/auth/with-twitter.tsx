import { useSocialSignIn } from "@/hooks/use-account";
import { m } from "@/i18n/messages";
import { IconBrandTwitterFilled } from "@tabler/icons-react";
import { Button } from "../ui/button";

type Props = {
  callbackURL?: string;
};

export default function SignInWithTwitter({ callbackURL }: Props) {
  const { mutate, isPending } = useSocialSignIn("twitter", callbackURL);

  return (
    <Button className="w-fit" variant="twitter" onClick={() => mutate()} disabled={isPending}>
      <IconBrandTwitterFilled className="size-5" />
      <span>{m.auth_sign_in_with_twitter()}</span>
    </Button>
  );
}
