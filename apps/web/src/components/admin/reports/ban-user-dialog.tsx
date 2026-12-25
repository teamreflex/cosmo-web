import StaffUserName from "@/components/admin/staff-user-name";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel, FieldTitle } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useHasPermission } from "@/hooks/use-has-permission";
import { m } from "@/i18n/messages";
import { formatError, LocalizedError } from "@/lib/client/errors";
import { banLengthLabel, reportOwed, reportTitle } from "@/lib/client/reports";
import { env } from "@/lib/env/client";
import { $banFromMarket } from "@/lib/functions/market-ban";
import { $banUser } from "@/lib/functions/staff-users";
import { lazyWithPreload } from "@/lib/lazy";
import { adminReportsQueryFilter } from "@/lib/queries/reports";
import { banLengthOptions, isReportOpen } from "@/lib/universal/reports";
import type { AdminReportDetail, BanScope, ReportTargetUser } from "@/lib/universal/reports";
import { type BanUser, banUserSchema } from "@/lib/universal/schema/reports";
import { staffUserText } from "@/lib/universal/staff-users";
import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { IconLoader2 } from "@tabler/icons-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Suspense, useId, useRef } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { RemoveMessage } from "./remove-message-field";

// chat's client and Effect download only with a message report
const RemoveMessageField = lazyWithPreload(() => import("./remove-message-field"));

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: AdminReportDetail;
  user: ReportTargetUser;
  // the bans the viewer may place that aren't in force, the default first
  scopes: readonly BanScope[];
};

const scopeOptions = {
  market: {
    ban: $banFromMarket,
    banned: m.admin_ban_banned_market,
    label: m.admin_ban_scope_market,
    hint: m.admin_ban_scope_market_hint,
    reasonHint: m.admin_ban_reason_hint_market,
    effect: m.admin_ban_effect_block_trades,
    liveTradesEffect: m.admin_ban_effect_keep_trades,
  },
  full: {
    ban: $banUser,
    banned: m.admin_ban_banned,
    label: () => m.admin_ban_scope_full({ appName: env.VITE_APP_NAME }),
    hint: m.admin_ban_scope_full_hint,
    reasonHint: m.admin_ban_reason_hint,
    effect: m.admin_ban_effect_sign_out,
    liveTradesEffect: m.admin_ban_effect_hold_trades,
  },
} as const;

/**
 * Bans a reported user, or a party to a dispute, from the market or the whole app.
 * The ban carries the report's id, so the server links it to this report, open or closed, and,
 * unless it is a dispute, resolves every open report on its target.
 * From an open message report it can also remove the message, which goes first because chat only
 * removes one under an open report. If that fails nobody is banned; if the ban then fails, the
 * message is already gone and trying again only bans.
 */
export default function BanUserDialog({ open, onOpenChange, report, user, scopes }: Props) {
  const scopeId = useId();
  const reasonId = useId();
  const lengthId = useId();
  const queryClient = useQueryClient();
  const hasPermission = useHasPermission();
  const removeMessage = useRef<RemoveMessage>(null);

  const form = useForm({
    resolver: standardSchemaResolver(banUserSchema),
    defaultValues: {
      scope: scopes[0] ?? "market",
      reason: "",
      length: "7d",
      removeMessage: true,
    } satisfies BanUser,
  });
  const scope = useWatch({ control: form.control, name: "scope" });

  const { target } = report;
  const removable =
    target.type === "message" &&
    target.message?.removed === false &&
    isReportOpen(report) &&
    env.VITE_CHAT_URL !== undefined &&
    hasPermission({ trade: ["remove-message"] })
      ? target.message
      : null;

  const mutation = useMutation({
    mutationFn: async (data: BanUser) => {
      if (removable !== null && data.removeMessage) {
        if (!(await removeMessage.current?.())) {
          throw new LocalizedError(
            m.admin_ban_message_not_removed({ username: staffUserText(user) }),
          );
        }
        toast.success(m.admin_reports_message_removed_toast());
      }
      await scopeOptions[data.scope].ban({
        data: {
          userId: user.id,
          reason: data.reason,
          expiresIn:
            banLengthOptions.find((option) => option.value === data.length)?.seconds ?? null,
          reportId: report.id,
        },
      });
    },
    onSuccess: (_, { scope }) => {
      toast.success(scopeOptions[scope].banned({ username: staffUserText(user) }));
      handleOpenChange(false);
    },
    onError: (error) => {
      toast.error(formatError(error));
    },
    // a failed ban can have removed the message, and a refused removal can mean the report closed
    onSettled: () => queryClient.invalidateQueries(adminReportsQueryFilter),
  });

  function handleOpenChange(next: boolean) {
    onOpenChange(next);
    if (!next) {
      form.reset();
      mutation.reset();
    }
  }

  function handleSubmit(data: BanUser) {
    mutation.mutate(data);
  }

  const reason = reportTitle(report.reason, reportOwed(report));
  const lengthItems = banLengthOptions.map((option) => ({
    value: option.value,
    label: banLengthLabel(option.value),
  }));
  // a dispute closes when its trade is settled, whoever is banned
  const dispute = target.type === "trade";
  const effects = [
    scopeOptions[scope].effect(),
    ...reportEffects(report),
    ...(user.liveTradeCount > 0
      ? [scopeOptions[scope].liveTradesEffect({ count: user.liveTradeCount })]
      : []),
    m.admin_ban_effect_close_offers(),
    m.admin_ban_effect_audit(),
  ];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <ParaglideMessage
              message={m.admin_ban_title}
              inputs={{ username: staffUserText(user) }}
              markup={{
                user: () => <StaffUserName user={user} link={false} />,
              }}
            />
          </DialogTitle>
          <DialogDescription>
            {dispute || report.otherOpenReportCount === 0
              ? m.admin_ban_from_report({ reason })
              : m.admin_ban_from_report_others({
                  reason,
                  count: report.otherOpenReportCount,
                })}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={form.handleSubmit(handleSubmit)} className="flex flex-col gap-4">
          <Controller
            control={form.control}
            name="scope"
            render={({ field }) => (
              <Field>
                <FieldTitle id={scopeId}>{m.admin_ban_scope()}</FieldTitle>
                <RadioGroup
                  aria-labelledby={scopeId}
                  value={field.value}
                  onValueChange={field.onChange}
                  className="gap-2"
                >
                  {scopes.map((value) => (
                    <label
                      key={value}
                      className="flex cursor-pointer items-start gap-2.5 rounded-md border border-border px-3 py-2.5 has-data-checked:border-cosmo/60 has-data-checked:bg-cosmo/10"
                    >
                      <RadioGroupItem value={value} className="mt-0.5" />
                      <span className="flex flex-col gap-0.5">
                        <span className="font-medium">{scopeOptions[value].label()}</span>
                        <span className="text-sm text-muted-foreground">
                          {scopeOptions[value].hint()}
                        </span>
                      </span>
                    </label>
                  ))}
                </RadioGroup>
              </Field>
            )}
          />
          <Controller
            control={form.control}
            name="reason"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={reasonId}>{m.admin_ban_reason()}</FieldLabel>
                <Textarea
                  id={reasonId}
                  rows={2}
                  maxLength={500}
                  className="resize-none"
                  aria-invalid={fieldState.invalid}
                  {...field}
                />
                <FieldDescription>{scopeOptions[scope].reasonHint()}</FieldDescription>
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            control={form.control}
            name="length"
            render={({ field }) => (
              <Field>
                <FieldLabel htmlFor={lengthId}>{m.admin_ban_length()}</FieldLabel>
                <Select
                  items={lengthItems}
                  value={field.value}
                  onValueChange={(value) => {
                    if (value !== null) field.onChange(value);
                  }}
                >
                  <SelectTrigger id={lengthId} className="w-full max-sm:data-[size=default]:h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {lengthItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          />
          {removable !== null && (
            <Suspense fallback={<Skeleton className="h-10" />}>
              <Controller
                control={form.control}
                name="removeMessage"
                render={({ field }) => (
                  <RemoveMessageField
                    ref={removeMessage}
                    messageId={removable.id}
                    reportId={report.id}
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                )}
              />
            </Suspense>
          )}
          <div className="flex flex-col gap-1.5 rounded-sm bg-secondary p-3">
            <span className="font-medium">{m.admin_ban_effects()}</span>
            <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
              {effects.map((effect) => (
                <li key={effect} className="flex gap-2">
                  <span aria-hidden="true" className="text-foreground">
                    ·
                  </span>
                  {effect}
                </li>
              ))}
            </ul>
          </div>
          <DialogFooter className="mt-2">
            <DialogClose
              render={<Button type="button" variant="outline" className="max-sm:h-11" />}
            >
              {m.common_cancel()}
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              className="max-sm:h-11"
              disabled={mutation.isPending}
            >
              <span>{m.admin_reports_ban()}</span>
              {mutation.isPending && <IconLoader2 className="animate-spin" />}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * What the ban does to the open reports: a dispute waits for its trade, and every other kind closes
 * with the rest on its target.
 */
function reportEffects(report: AdminReportDetail) {
  const open = isReportOpen(report);
  if (report.target.type === "trade") {
    return open ? [m.admin_ban_effect_keep_dispute()] : [];
  }
  const count = report.otherOpenReportCount;
  if (count === 0) {
    return open ? [m.admin_ban_effect_resolve()] : [];
  }
  return [
    open
      ? m.admin_ban_effect_resolve_others({ count })
      : m.admin_ban_effect_resolve_open({ count }),
  ];
}
