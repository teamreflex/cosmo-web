import { Button } from "@/components/ui/button";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { $recacheCollectionImages } from "@/lib/functions/collections";
import { cn } from "@/lib/utils";
import type { Collection } from "@apollo/database/indexer/types";
import { IconPhotoDown } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

type Props = {
  id: string;
  onSaved: (saved: Collection[]) => void;
};

export default function CollectionRecacheButton({ id, onSaved }: Props) {
  const mutation = useMutation({
    mutationFn: $recacheCollectionImages,
    onSuccess: (updated) => {
      toast.success(m.admin_collection_images_recached());
      onSaved([updated]);
    },
    onError: (error) => toast.error(formatError(error)),
  });

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => mutation.mutate({ data: { id } })}
      disabled={mutation.isPending}
    >
      <IconPhotoDown className={cn("size-4", mutation.isPending && "animate-pulse")} />
      <span>{m.admin_collection_recache_images()}</span>
    </Button>
  );
}
