import { db } from "@/lib/server/db";
import type { DbOrTx } from "@/lib/server/db";
import { fetchStaffUsers, staffUser, staffUserFields } from "@/lib/server/staff-users.server";
import type { StaffUserRow } from "@/lib/server/staff-users.server";
import type { StaffAuditQueryInput } from "@/lib/universal/schema/staff-audit";
import type {
  AdminAuditDetail,
  AdminAuditRow,
  AdminAuditTarget,
  AuditStaffMember,
  BanHistoryEntry,
} from "@/lib/universal/staff-audit";
import { parseRole } from "@apollo/auth";
import { user } from "@apollo/database/auth";
import { cosmoAccounts, staffAudit } from "@apollo/database/web/schema";
import type { StaffAuditDetail, StaffAuditTargetType } from "@apollo/database/web/types";
import { and, EmptyFilter, eq, gt, sql } from "drizzle-orm";

const AUDIT_PAGE_SIZE = 50;

type ReportReadAuditEntry = {
  staffId: string;
  action: "report:read";
  reportId: string;
};

type ReportAuditEntry = {
  staffId: string;
  action: "report:resolve" | "report:dismiss" | "report:escalate";
  reportId: string;
};

type BanAuditEntry = {
  staffId: string;
  action: "user:ban" | "user:market-ban";
  userId: string;
  reportId: string | null;
  detail: Extract<StaffAuditDetail, { kind: "ban" }>;
};

type UnbanAuditEntry = {
  staffId: string;
  action: "user:unban" | "user:market-unban";
  userId: string;
};

type SetRoleAuditEntry = {
  staffId: string;
  action: "user:set-role";
  userId: string;
  detail: Extract<StaffAuditDetail, { kind: "set-role" }>;
};

type ApiKeyAuditEntry = {
  staffId: string;
  action: "api-key:create" | "api-key:update" | "api-key:delete";
  apiKeyId: string;
  detail: Extract<StaffAuditDetail, { kind: "api-key" }>;
};

type MetadataAuditEntry = {
  staffId: string;
  action: "metadata:update";
  slug: string;
};

type TradeAuditEntry = {
  staffId: string;
  action: "trade:dispute" | "trade:complete" | "trade:cancel" | "trade:remind";
  tradeId: string;
  reportId: string | null;
};

type TradeExtendAuditEntry = {
  staffId: string;
  action: "trade:extend";
  tradeId: string;
  reportId: string | null;
  detail: Extract<StaffAuditDetail, { kind: "trade-extend" }>;
};

type FeedbackRemoveAuditEntry = {
  staffId: string;
  action: "feedback:remove";
  feedbackId: string;
  reportId: string | null;
  detail: Extract<StaffAuditDetail, { kind: "feedback" }>;
};

/**
 * Entries written without checking for a recent duplicate, so several can go
 * in one insert.
 */
type UndeduplicatedAuditEntry =
  | ReportAuditEntry
  | BanAuditEntry
  | UnbanAuditEntry
  | SetRoleAuditEntry
  | ApiKeyAuditEntry
  | MetadataAuditEntry
  | TradeAuditEntry
  | TradeExtendAuditEntry
  | FeedbackRemoveAuditEntry;

export type StaffAuditEntry = ReportReadAuditEntry | UndeduplicatedAuditEntry;

function toAuditRow(entry: StaffAuditEntry): typeof staffAudit.$inferInsert {
  switch (entry.action) {
    case "report:read":
    case "report:resolve":
    case "report:dismiss":
    case "report:escalate":
      return {
        staffId: entry.staffId,
        action: entry.action,
        targetType: "report",
        targetId: entry.reportId,
        reportId: entry.reportId,
      };
    case "user:ban":
    case "user:market-ban":
      return {
        staffId: entry.staffId,
        action: entry.action,
        targetType: "user",
        targetId: entry.userId,
        reportId: entry.reportId,
        detail: entry.detail,
      };
    case "user:unban":
    case "user:market-unban":
      return {
        staffId: entry.staffId,
        action: entry.action,
        targetType: "user",
        targetId: entry.userId,
      };
    case "user:set-role":
      return {
        staffId: entry.staffId,
        action: entry.action,
        targetType: "user",
        targetId: entry.userId,
        detail: entry.detail,
      };
    case "api-key:create":
    case "api-key:update":
    case "api-key:delete":
      return {
        staffId: entry.staffId,
        action: entry.action,
        targetType: "api-key",
        targetId: entry.apiKeyId,
        detail: entry.detail,
      };
    case "metadata:update":
      return {
        staffId: entry.staffId,
        action: entry.action,
        targetType: "collection",
        targetId: entry.slug,
      };
    case "trade:dispute":
    case "trade:complete":
    case "trade:cancel":
    case "trade:remind":
      return {
        staffId: entry.staffId,
        action: entry.action,
        targetType: "trade",
        targetId: entry.tradeId,
        reportId: entry.reportId,
      };
    case "trade:extend":
      return {
        staffId: entry.staffId,
        action: entry.action,
        targetType: "trade",
        targetId: entry.tradeId,
        reportId: entry.reportId,
        detail: entry.detail,
      };
    case "feedback:remove":
      return {
        staffId: entry.staffId,
        action: entry.action,
        targetType: "feedback",
        targetId: entry.feedbackId,
        reportId: entry.reportId,
        detail: entry.detail,
      };
  }
}

/**
 * Append a staff read or action to the audit log, or several undeduplicated
 * entries in one insert.
 */
export async function recordStaffAudit(
  executor: DbOrTx,
  entries: StaffAuditEntry | UndeduplicatedAuditEntry[],
) {
  /**
   * Reads are logged once per staff visit: SSR, hydration and query
   * invalidation would otherwise log the same report several times.
   */
  if (!Array.isArray(entries) && entries.action === "report:read") {
    const recent = await executor.$count(
      staffAudit,
      and(
        eq(staffAudit.staffId, entries.staffId),
        eq(staffAudit.action, entries.action),
        eq(staffAudit.targetType, "report"),
        eq(staffAudit.targetId, entries.reportId),
        gt(staffAudit.createdAt, sql`now() - interval '10 minutes'`),
      ),
    );
    if (recent > 0) {
      return;
    }
  }

  const rows = (Array.isArray(entries) ? entries : [entries]).map(toAuditRow);
  // values() throws on an empty list, as when a ban finds no open reports
  if (rows.length > 0) {
    await executor.insert(staffAudit).values(rows);
  }
}

/**
 * One page of the audit log, newest first. The first page also carries how
 * many rows match the filters in total, the only page the client reads it
 * from.
 */
export async function fetchStaffAudit(input: StaffAuditQueryInput) {
  const rows = await db.query.staffAudit.findMany({
    where: {
      staffId: input.staffId ?? EmptyFilter,
      action: input.action ?? EmptyFilter,
      id: { lt: input.cursor ?? EmptyFilter },
    },
    orderBy: { id: "desc" },
    limit: AUDIT_PAGE_SIZE,
    with: {
      staff: {
        columns: { ...staffUserFields.columns, role: true },
        with: staffUserFields.with,
      },
      report: { columns: { id: true, status: true } },
    },
  });
  const total =
    input.cursor === undefined
      ? await db.$count(
          staffAudit,
          and(
            input.staffId ? eq(staffAudit.staffId, input.staffId) : undefined,
            input.action ? eq(staffAudit.action, input.action) : undefined,
          ),
        )
      : undefined;

  const users = await fetchStaffUsers(
    rows.flatMap((row) => {
      if (row.targetType === "user") {
        return [row.targetId];
      }
      return row.detail?.kind === "api-key" ? [row.detail.ownerId] : [];
    }),
  );

  const last = rows.at(-1);
  return {
    rows: rows.map((row): AdminAuditRow => ({
      id: row.id,
      createdAt: row.createdAt,
      action: row.action,
      staff: row.staff === null ? null : { ...staffUser(row.staff), role: row.staff.role },
      report: row.report,
      detail: row.detail === null ? null : toAuditDetail(row.detail),
      target: toAuditTarget(row, users),
    })),
    nextCursor: rows.length === AUDIT_PAGE_SIZE && last ? last.id : undefined,
    total,
  };
}

/**
 * Every ban staff placed on a user or lifted, from the app and from the market, newest first.
 * A ban that ran out has no row of its own, since its length says when it did.
 */
export async function fetchBanHistory(userId: string): Promise<BanHistoryEntry[]> {
  const rows = await db.query.staffAudit.findMany({
    where: {
      targetType: "user",
      targetId: userId,
      action: { in: ["user:ban", "user:unban", "user:market-ban", "user:market-unban"] },
    },
    columns: { id: true, createdAt: true, action: true, detail: true },
    with: { staff: staffUserFields },
    orderBy: { id: "desc" },
  });

  return rows.map((row): BanHistoryEntry => {
    const entry = { id: row.id, createdAt: row.createdAt, staff: staffUser(row.staff) };
    switch (row.action) {
      case "user:ban":
      case "user:market-ban":
        // recordStaffAudit always stores the ban's detail with these rows
        if (row.detail?.kind !== "ban") {
          throw new Error(`Audit row ${row.id} bans with no detail`);
        }
        return {
          ...entry,
          action: row.action,
          expiresIn: row.detail.expiresIn,
          reason: row.detail.reason,
        };
      case "user:unban":
      case "user:market-unban":
        return { ...entry, action: row.action };
      default:
        throw new Error(`Audit row ${row.id} is not about a ban`);
    }
  });
}

function toAuditTarget(
  row: {
    targetType: StaffAuditTargetType;
    targetId: string;
    detail: StaffAuditDetail | null;
  },
  users: Map<string, StaffUserRow>,
): AdminAuditTarget {
  switch (row.targetType) {
    case "user":
      return {
        type: "user",
        id: row.targetId,
        user: staffUser(users.get(row.targetId) ?? null),
      };
    case "report":
      return { type: "report", id: row.targetId };
    case "api-key":
      // recordStaffAudit always stores the key's detail with these rows
      if (row.detail?.kind !== "api-key") {
        throw new Error(`Audit row on API key ${row.targetId} has no detail`);
      }
      return {
        type: "api-key",
        id: row.targetId,
        name: row.detail.name,
        owner: staffUser(users.get(row.detail.ownerId) ?? null),
        enabled: row.detail.enabled,
      };
    case "collection":
      return { type: "collection", slug: row.targetId };
    case "trade":
      return { type: "trade", id: row.targetId };
    case "message":
      // apps/chat always stores the message's trade with these rows
      if (row.detail?.kind !== "message") {
        throw new Error(`Audit row on message ${row.targetId} has no detail`);
      }
      return { type: "message", id: row.targetId, tradeId: row.detail.tradeId };
    case "feedback":
      // recordStaffAudit always stores the rating's trade with these rows
      if (row.detail?.kind !== "feedback") {
        throw new Error(`Audit row on feedback ${row.targetId} has no detail`);
      }
      return {
        type: "feedback",
        id: row.targetId,
        tradeId: row.detail.tradeId,
      };
  }
}

/**
 * API key, message and feedback details are shown as the target instead.
 */
function toAuditDetail(detail: StaffAuditDetail): AdminAuditDetail | null {
  switch (detail.kind) {
    case "ban":
      return { kind: "ban", expiresIn: detail.expiresIn };
    case "set-role":
      return {
        kind: "set-role",
        from: parseRole(detail.from),
        to: parseRole(detail.to),
      };
    case "trade-extend":
      return {
        kind: "trade-extend",
        deadlineAt: new Date(detail.deadlineAt),
        hours: detail.hours,
      };
    case "api-key":
    case "message":
    case "feedback":
      return null;
  }
}

/**
 * Everyone with at least one audit row, for the log's Staff filter. Demoted
 * and deleted staff stay listed because their rows remain; deleted staff
 * have no name and sort last.
 */
export async function fetchAuditStaff(): Promise<AuditStaffMember[]> {
  const staffIds = db.selectDistinct({ id: staffAudit.staffId }).from(staffAudit).as("audit_staff");
  const staff = await db
    .select({
      id: staffIds.id,
      user: {
        name: user.name,
        username: user.username,
        displayUsername: user.displayUsername,
        avatar: user.avatar,
      },
      cosmoAccount: { username: cosmoAccounts.username },
    })
    .from(staffIds)
    .leftJoin(user, eq(user.id, staffIds.id))
    .leftJoin(
      cosmoAccounts,
      and(eq(cosmoAccounts.userId, user.id), eq(cosmoAccounts.isPrimary, true)),
    );

  return staff
    .map((row) => ({
      id: row.id,
      user: row.user === null ? null : staffUser({ ...row.user, cosmoAccount: row.cosmoAccount }),
    }))
    .toSorted((a, b) =>
      a.user === null || b.user === null
        ? Number(a.user === null) - Number(b.user === null)
        : a.user.username.localeCompare(b.user.username),
    );
}
