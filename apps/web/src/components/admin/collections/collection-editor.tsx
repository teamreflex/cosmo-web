import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { uploadToPresignedUrl } from "@/lib/client/upload";
import { $getCollectionMediaUploadUrl, $updateCollection } from "@/lib/functions/collections";
import {
  type UpdateCollectionInput,
  updateCollectionSchema,
} from "@/lib/universal/schema/collections";
import type { Collection } from "@apollo/database/indexer/types";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { IconLoader2 } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { FormProvider, useForm, useFormState } from "react-hook-form";
import { toast } from "sonner";
import CollectionDisplay from "./collection-display";
import CollectionForm from "./collection-form";
import CollectionRecacheButton from "./collection-recache-button";
import CollectionRefetchButton from "./collection-refetch-button";

type Props = {
  collection: Collection;
  onSaved: (saved: Collection[]) => void;
};

function toFormValues(c: Collection): UpdateCollectionInput {
  return {
    id: c.id,
    artist: c.artist,
    member: c.member,
    members: c.members,
    season: c.season,
    class: c.class,
    collectionNo: c.collectionNo,
    textColor: c.textColor,
    backgroundColor: c.backgroundColor,
    accentColor: c.accentColor,
    onOffline: c.onOffline,
    hasAudio: c.hasAudio,
    unobtainable: c.unobtainable,
    frontMedia: c.frontMedia,
  };
}

export default function CollectionEditor({ collection, onSaved }: Props) {
  const [stagedFile, setStagedFile] = useState<File | null>(null);

  const form = useForm({
    resolver: standardSchemaResolver(updateCollectionSchema),
    defaultValues: toFormValues(collection),
  });
  const { reset } = form;

  // a bulk edit can change the open collection, so follow it but keep what is typed and not saved
  useEffect(() => {
    reset(toFormValues(collection), { keepDirtyValues: true, keepDirty: true });
  }, [collection, reset]);

  const updateMutation = useMutation({
    mutationFn: $updateCollection,
    onSuccess: (updated) => {
      toast.success(m.admin_collection_updated());
      onSaved([updated]);
      setStagedFile(null);
      reset(toFormValues(updated));
    },
    onError: (error) => toast.error(formatError(error)),
  });

  async function handleSubmit(data: UpdateCollectionInput) {
    let frontMedia = data.frontMedia;

    if (stagedFile) {
      const objektClass =
        data.class === "Motion" ? "Motion" : data.class === "Double" ? "Double" : null;

      if (objektClass === null) {
        toast.error(m.admin_collection_media_class_hint());
        return;
      }

      try {
        frontMedia = await uploadToPresignedUrl(
          () =>
            $getCollectionMediaUploadUrl({
              data: {
                slug: collection.slug,
                artist: data.artist,
                objektClass,
                contentType: "video/mp4",
                contentLength: stagedFile.size,
              },
            }),
          stagedFile,
        );
      } catch {
        toast.error(m.admin_collection_media_upload_failed());
        return;
      }
    }

    await updateMutation.mutateAsync({ data: { ...data, frontMedia } });
  }

  return (
    <FormProvider {...form}>
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <CollectionDisplay collection={collection} />

        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-sm font-semibold">{collection.collectionId}</h2>
            <div className="flex gap-2">
              <CollectionRecacheButton id={collection.id} slug={collection.slug} />
              <CollectionRefetchButton id={collection.id} form={form} />
            </div>
          </div>

          <form onSubmit={form.handleSubmit(handleSubmit)} className="flex flex-col gap-4">
            <CollectionForm
              currentMedia={collection.frontMedia}
              stagedFile={stagedFile}
              onFileSelect={setStagedFile}
            />
            <SaveBar
              onReset={() => {
                form.reset();
                setStagedFile(null);
              }}
            />
          </form>
        </div>
      </div>
    </FormProvider>
  );
}

function SaveBar({ onReset }: { onReset: () => void }) {
  const { isSubmitting, isDirty, dirtyFields } = useFormState();

  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-card p-2.5">
      {isDirty ? (
        <>
          <span className="size-2 shrink-0 rounded-full bg-cosmo" />
          <span className="text-sm">
            {m.admin_collection_unsaved_changes({
              count: Object.keys(dirtyFields).length,
            })}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(dirtyFields).map((field) => (
              <Badge key={field} variant="pill">
                {field}
              </Badge>
            ))}
          </div>
        </>
      ) : (
        <span className="text-sm text-muted-foreground">{m.admin_collection_no_changes()}</span>
      )}

      <div className="ml-auto flex gap-2">
        <Button type="button" variant="ghost" disabled={!isDirty || isSubmitting} onClick={onReset}>
          {m.common_reset()}
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          <span>{m.common_save()}</span>
          {isSubmitting && <IconLoader2 className="size-4 animate-spin" />}
        </Button>
      </div>
    </div>
  );
}
