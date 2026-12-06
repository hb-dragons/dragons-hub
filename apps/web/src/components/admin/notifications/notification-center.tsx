"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormatter } from "@/lib/use-formatter";
import useSWR, { useSWRConfig } from "swr";
import { SWR_KEYS } from "@/lib/swr-keys";
import { queries } from "@/lib/swr-queries";
import { api } from "@/lib/api";
import { Link } from "@/lib/navigation";
import { toast } from "sonner";
import { Badge } from "@dragons/ui/components/badge";
import { Button } from "@dragons/ui/components/button";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingState } from "@/components/ui/loading-state";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@dragons/ui/components/card";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@dragons/ui/components/tabs";
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Eye,
  RotateCcw,
} from "lucide-react";
import type {
  NotificationItem,
  FailedNotificationItem,
} from "./types";

const PAGE_SIZE = 20;

const statusVariantMap: Record<
  string,
  "success" | "secondary" | "destructive" | "outline"
> = {
  sent: "success",
  read: "secondary",
  failed: "destructive",
  pending: "outline",
};

const urgencyVariantMap: Record<string, "destructive" | "secondary"> = {
  immediate: "destructive",
  routine: "secondary",
};

const entityTypeVariantMap: Record<
  string,
  "default" | "secondary" | "outline"
> = {
  match: "default",
  booking: "secondary",
  referee: "outline",
};

// The API types entityType/status/urgency as bare strings, so an unrecognised
// value is reachable at runtime. Map only what the catalog actually has and
// fall back to a generic label rather than rendering the raw enum token.
const ENTITY_TYPE_KEYS = new Set(["match", "booking", "referee", "task"]);
const STATUS_KEYS = new Set([
  "pending",
  "sent",
  "sent_ticket",
  "delivered",
  "read",
  "failed",
]);
const URGENCY_KEYS = new Set(["immediate", "routine"]);

type NotificationsTranslator = ReturnType<typeof useTranslations<"notifications">>;

function enumLabel(
  t: NotificationsTranslator,
  group: "entityTypes" | "statuses" | "urgencies",
  known: Set<string>,
  value: string,
): string {
  const key = known.has(value) ? value : "unknown";
  return t(`${group}.${key}` as Parameters<typeof t>[0]);
}

export function NotificationCenter() {
  const t = useTranslations("notifications");
  const format = useFormatter();
  const { mutate } = useSWRConfig();

  const [page, setPage] = useState(0);
  const [failedPage, setFailedPage] = useState(1);

  const offset = page * PAGE_SIZE;
  const inboxKey = SWR_KEYS.notifications(PAGE_SIZE, offset);
  const failedKey = SWR_KEYS.domainEventsFailed(failedPage, PAGE_SIZE);

  const notificationsQ = queries.notifications(PAGE_SIZE, offset);
  const domainEventsFailedQ = queries.domainEventsFailed(failedPage, PAGE_SIZE);

  const {
    data: inboxData,
    error: inboxError,
    isLoading: inboxLoading,
    mutate: reloadInbox,
  } = useSWR(inboxKey, notificationsQ.fetcher);
  const {
    data: failedData,
    error: failedError,
    isLoading: failedLoading,
    mutate: reloadFailed,
  } = useSWR(failedKey, domainEventsFailedQ.fetcher);

  const notifications = inboxData?.notifications ?? [];
  const totalInbox = inboxData?.total ?? 0;
  const failedNotifications = failedData?.notifications ?? [];
  const totalFailed = failedData?.total ?? 0;

  const totalInboxPages = Math.max(1, Math.ceil(totalInbox / PAGE_SIZE));
  const totalFailedPages = Math.max(1, Math.ceil(totalFailed / PAGE_SIZE));

  async function handleMarkRead(id: number) {
    try {
      await api.notifications.markRead(id);
      await mutate(inboxKey);
    } catch {
      toast.error(t("retryFailed"));
    }
  }

  async function handleMarkAllRead() {
    try {
      await api.notifications.markAllRead();
      await mutate(inboxKey);
    } catch {
      toast.error(t("retryFailed"));
    }
  }

  async function handleRetry(id: number) {
    try {
      await api.notifications.retry(id);
      toast.success(t("retrySuccess"));
      await mutate(failedKey);
    } catch {
      toast.error(t("retryFailed"));
    }
  }

  function formatTimestamp(dateStr: string): string {
    return format.dateTime(new Date(dateStr), {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function truncateBody(body: string, max = 120): string {
    if (body.length <= max) return body;
    return body.slice(0, max).trimEnd() + "\u2026";
  }

  return (
    <Tabs defaultValue="inbox">
      <div className="flex items-center justify-between">
        <TabsList>
          <TabsTrigger value="inbox">
            {t("tabs.inbox")}
            {totalInbox > 0 && (
              <span className="ml-1.5 text-xs text-muted-foreground">
                ({totalInbox})
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="failed">
            {t("tabs.failed")}
            {totalFailed > 0 && (
              <span className="ml-1.5 text-xs text-muted-foreground">
                ({totalFailed})
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        <Button variant="outline" size="sm" onClick={() => { void handleMarkAllRead(); }}>
          <CheckCheck className="mr-2 h-4 w-4" />
          {t("markAllRead")}
        </Button>
      </div>

      {/* Inbox Tab */}
      <TabsContent value="inbox" className="mt-4 space-y-3">
        {/* An unreachable API is not an empty inbox. */}
        {inboxError ? (
          <ErrorState onRetry={() => { void reloadInbox(); }} />
        ) : inboxLoading && !inboxData ? (
          <LoadingState rows={4} />
        ) : notifications.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
          <>
            {notifications.map((item) => (
              <InboxCard
                key={item.id}
                item={item}
                t={t}
                formatTimestamp={formatTimestamp}
                truncateBody={truncateBody}
                onMarkRead={(id) => { void handleMarkRead(id); }}
              />
            ))}
            <Pagination
              page={page}
              totalPages={totalInboxPages}
              onPrev={() => setPage((p) => Math.max(0, p - 1))}
              onNext={() =>
                setPage((p) => Math.min(totalInboxPages - 1, p + 1))
              }
              t={t}
            />
          </>
        )}
      </TabsContent>

      {/* Failed Tab */}
      <TabsContent value="failed" className="mt-4 space-y-3">
        {failedError ? (
          <ErrorState onRetry={() => { void reloadFailed(); }} />
        ) : failedLoading && !failedData ? (
          <LoadingState rows={4} />
        ) : failedNotifications.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
          <>
            {failedNotifications.map((item) => (
              <FailedCard
                key={item.id}
                item={item}
                t={t}
                formatTimestamp={formatTimestamp}
                onRetry={(id) => { void handleRetry(id); }}
              />
            ))}
            <Pagination
              page={failedPage - 1}
              totalPages={totalFailedPages}
              onPrev={() => setFailedPage((p) => Math.max(1, p - 1))}
              onNext={() =>
                setFailedPage((p) => Math.min(totalFailedPages, p + 1))
              }
              t={t}
            />
          </>
        )}
      </TabsContent>
    </Tabs>
  );
}

function InboxCard({
  item,
  t,
  formatTimestamp,
  truncateBody,
  onMarkRead,
}: {
  item: NotificationItem;
  t: ReturnType<typeof useTranslations<"notifications">>;
  formatTimestamp: (d: string) => string;
  truncateBody: (b: string, max?: number) => string;
  onMarkRead: (id: number) => void;
}) {
  const isUnread = !item.readAt;

  return (
    <Card
      className={
        isUnread ? "border-l-4 border-l-primary" : "border-l-4 border-l-transparent"
      }
    >
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <CardTitle className="text-sm font-medium leading-snug">
              <Link
                href={item.deepLinkPath}
                className="hover:underline"
              >
                {item.title}
              </Link>
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              {truncateBody(item.body)}
            </CardDescription>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {formatTimestamp(item.createdAt)}
          </span>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant={entityTypeVariantMap[item.entityType] ?? "outline"}
              className="text-xs"
            >
              {enumLabel(t, "entityTypes", ENTITY_TYPE_KEYS, item.entityType)}
            </Badge>
            <Badge
              variant={statusVariantMap[item.status] ?? "outline"}
              className="text-xs"
            >
              {enumLabel(t, "statuses", STATUS_KEYS, item.status)}
            </Badge>
            <Badge
              variant={urgencyVariantMap[item.urgency] ?? "secondary"}
              className="text-xs"
            >
              {enumLabel(t, "urgencies", URGENCY_KEYS, item.urgency)}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {item.entityName}
            </span>
          </div>
          {isUnread && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => onMarkRead(item.id)}
            >
              <Eye className="mr-1 h-3 w-3" />
              {t("markRead")}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function FailedCard({
  item,
  t,
  formatTimestamp,
  onRetry,
}: {
  item: FailedNotificationItem;
  t: ReturnType<typeof useTranslations<"notifications">>;
  formatTimestamp: (d: string) => string;
  onRetry: (id: number) => void;
}) {
  return (
    <Card className="border-l-4 border-l-destructive">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <CardTitle className="text-sm font-medium leading-snug">
              {item.title}
            </CardTitle>
            {item.errorMessage && (
              <CardDescription className="mt-1 text-xs text-destructive">
                {item.errorMessage}
              </CardDescription>
            )}
          </div>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {formatTimestamp(item.createdAt)}
          </span>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="text-xs">
              {item.entityName}
            </Badge>
            <Badge variant="destructive" className="text-xs">
              {enumLabel(t, "statuses", STATUS_KEYS, item.status)}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {t("columns.retries")}: {item.retryCount}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => onRetry(item.id)}
          >
            <RotateCcw className="mr-1 h-3 w-3" />
            {t("retry")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function Pagination({
  page,
  totalPages,
  onPrev,
  onNext,
  t,
}: {
  page: number;
  totalPages: number;
  onPrev: () => void;
  onNext: () => void;
  t: NotificationsTranslator;
}) {
  return (
    <div className="flex items-center justify-center gap-2 pt-2">
      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8"
        disabled={page <= 0}
        onClick={onPrev}
        aria-label={t("pagination.previous")}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span className="text-sm tabular-nums text-muted-foreground">
        {t("pagination.pageOf", { page: page + 1, total: totalPages })}
      </span>
      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8"
        disabled={page >= totalPages - 1}
        onClick={onNext}
        aria-label={t("pagination.next")}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}
