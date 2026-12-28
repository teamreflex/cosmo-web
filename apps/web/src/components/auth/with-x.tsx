import { useSocialSignIn } from "@/hooks/use-account";
import { m } from "@/i18n/messages";
import { IconBrandX } from "@tabler/icons-react";
import { Button } from "../ui/button";

type Props = {
  callbackURL?: string;
};

export default function SignInWithX({ callbackURL }: Props) {
  const { mutate, isPending } = useSocialSignIn("twitter", callbackURL);

  return (
    <Button className="w-fit" variant="x" onClick={() => mutate()} disabled={isPending}>
      <IconBrandX className="size-5" />
      <span>{m.auth_sign_in_with_x()}</span>
    </Button>
  );
}
