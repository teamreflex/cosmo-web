import SelectionBar from "@/components/selection-bar";
import SelectionPopover from "@/components/selection-popover";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { $updateCollectionColors } from "@/lib/functions/collections";
import { adminCollectionQuery } from "@/lib/queries/collections";
import {
  type CollectionColorChange,
  collectionColorChangeSchema,
  type CollectionColorField,
  collectionColorFields,
} from "@/lib/universal/schema/collections";
import type { Collection } from "@apollo/database/indexer/types";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { IconColorPicker, IconListDetails, IconLoader2 } from "@tabler/icons-react";
import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { type ComponentProps, Suspense } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import CollectionColorsLog from "./collection-colors-log";
import ColorSwatch from "./color-swatch";

const fieldLabels = {
  textColor: m.admin_collection_text_color,
  backgroundColor: m.admin_collection_background_color,
  accentColor: m.admin_collection_accent_color,
} satisfies Record<CollectionColorField, () => string>;

type Props = {
  openSlug: string;
  selection: ReadonlyMap<string, Collection>;
  onSelectionChange: (selection: ReadonlyMap<string, Collection>) => void;
  onSaved: (saved: Collection[]) => void;
};

/**
 * Bar that sets one color on every selected collection.
 * The selection stays after a save, so another color can be set on the same collections.
 */
export default function CollectionColorsBar({
  openSlug,
  selection,
  onSelectionChange,
  onSaved,
}: Props) {
  const form = useForm<CollectionColorChange>({
    resolver: standardSchemaResolver(collectionColorChangeSchema),
    defaultValues: { field: "textColor", color: "" },
  });

  const mutation = useMutation({
    mutationFn: (change: CollectionColorChange) =>
      $updateCollectionColors({ data: { ...change, ids: [...selection.keys()] } }),
    onSuccess: (updated) => {
      toast.success(m.admin_collection_colors_updated({ count: updated.length }));
      onSaved(updated);
    },
    onError: (error) => toast.error(formatError(error)),
  });

  const fieldItems = collectionColorFields.map((field) => ({
    value: field,
    label: fieldLabels[field](),
  }));

  return (
    <SelectionBar count={selection.size} onClear={() => onSelectionChange(new Map())}>
      <form
        onSubmit={form.handleSubmit((change) => mutation.mutate(change))}
        className="flex flex-wrap items-center justify-center gap-2"
      >
        <Controller
          control={form.control}
          name="field"
          render={({ field }) => (
            <Select
              items={fieldItems}
              value={field.value}
              onValueChange={(value) => {
                if (value !== null) field.onChange(value);
              }}
            >
              <SelectTrigger size="sm" aria-label={m.admin_collection_colors_field()}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {fieldItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />

        <Controller
          control={form.control}
          name="color"
          render={({ field, fieldState }) => (
            <div className="flex gap-1">
              <ColorSwatch
                aria-label={m.admin_collection_colors_color()}
                value={field.value}
                onChange={field.onChange}
                className="h-8"
              />
              <Input
                aria-label={m.admin_collection_colors_color()}
                aria-invalid={fieldState.invalid}
                placeholder="#000000"
                autoComplete="off"
                spellCheck={false}
                className="h-8 w-24 font-mono"
                {...field}
              />
            </div>
          )}
        />

        {openSlug === "" ? (
          <CopyButton disabled />
        ) : (
          <Suspense fallback={<CopyButton disabled />}>
            <CopyOpenColor
              slug={openSlug}
              onCopy={(collection) =>
                form.setValue("color", collection[form.getValues("field")], {
                  shouldValidate: true,
                })
              }
            />
          </Suspense>
        )}

        <Button type="submit" size="sm" disabled={mutation.isPending}>
          <span>{m.admin_collection_colors_apply()}</span>
          {mutation.isPending && <IconLoader2 className="animate-spin" />}
        </Button>
      </form>

      <ButtonGroup>
        <SelectionPopover
          items={Array.from(selection, ([key, collection]) => ({ key, collection }))}
          onRemove={(id) =>
            onSelectionChange(new Map([...selection].filter(([key]) => key !== id)))
          }
          icon={<IconListDetails />}
        />
        <CollectionColorsLog control={form.control} collections={[...selection.values()]} />
      </ButtonGroup>
    </SelectionBar>
  );
}

function CopyOpenColor({
  slug,
  onCopy,
}: {
  slug: string;
  onCopy: (collection: Collection) => void;
}) {
  const { data } = useSuspenseQuery(adminCollectionQuery(slug));

  if (!data) {
    return <CopyButton disabled />;
  }

  return <CopyButton onClick={() => onCopy(data)} />;
}

function CopyButton(props: Pick<ComponentProps<typeof Button>, "disabled" | "onClick">) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      title={m.admin_collection_colors_copy()}
      {...props}
    >
      <IconColorPicker />
      <span>{m.common_copy()}</span>
    </Button>
  );
}
