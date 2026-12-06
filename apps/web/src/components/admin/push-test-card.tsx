"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormatter } from "@/lib/use-formatter";
import useSWR from "swr";
import { queries } from "@/lib/swr-queries";
import { api, APIError } from "@/lib/api";
import { toast } from "sonner";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@dragons/ui/components/card";
import { Button } from "@dragons/ui/components/button";
import { Textarea } from "@dragons/ui/components/textarea";
import { Label } from "@dragons/ui/components/label";
import { Badge } from "@dragons/ui/components/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@dragons/ui/components/table";
import { Loader2, Send } from "lucide-react";

const statusVariant: Record<
  string,
  "success" | "secondary" | "destructive" | "outline"
> = {
  delivered: "success",
  sent_ticket: "secondary",
  sent: "secondary",
  pending: "outline",
  failed: "destructive",
};

// The API types this status as a bare string, so an unrecognised value is
// reachable. Translate what the catalog knows; label the rest generically
// instead of leaking the raw enum token into the UI.
const STATUS_KEYS = new Set(Object.keys(statusVariant));

export function PushTestCard() {
  const t = useTranslations("settings.pushTest");
  const format = useFormatter();
  const formatDate = (iso: string | null): string => {
    if (!iso) return "—";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "—" : format.dateTime(d, "full");
  };
  const tStatus = useTranslations("notifications.statuses");
  const statusLabel = (status: string) =>
    tStatus(
      (STATUS_KEYS.has(status) ? status : "unknown") as Parameters<typeof tStatus>[0],
    );
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  const recentQ = queries.testPushRecent();
  const { data, mutate } = useSWR(recentQ.key, recentQ.fetcher, { refreshInterval: 5000 });

  async function handleSend() {
    setSending(true);
    try {
      const trimmed = message.trim();
      const body = trimmed.length > 0 ? { message: trimmed } : {};
      const res = await api.notificationTest.sendTestPush(body);
      const total = res.tickets.length;
      const failed = res.tickets.filter((t) => t.status === "failed").length;
      if (failed === 0) {
        toast.success(t("toast.success", { count: res.deviceCount }));
      } else {
        toast.warning(
          t("toast.partialFailure", { failed: String(failed), total: String(total) }),
        );
      }
      setMessage("");
      await mutate();
    } catch (err) {
      if (err instanceof APIError) {
        if (err.code === "NO_DEVICES") {
          toast.error(t("noDevicesError"));
        } else if (err.status === 403) {
          toast.error(t("permissionError"));
        } else {
          toast.error(err.message || t("genericError"));
        }
      } else {
        toast.error(t("genericError"));
      }
    } finally {
      setSending(false);
    }
  }

  const results = data?.results ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="space-y-6">
          <div className="grid max-w-xl gap-3">
            <Label htmlFor="push-test-message">{t("messageLabel")}</Label>
            <Textarea
              id="push-test-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t("messagePlaceholder")}
              rows={3}
              maxLength={180}
              disabled={sending}
            />
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground text-xs">
                {message.length}/180
              </span>
              <Button
                onClick={() => { void handleSend(); }}
                disabled={sending}
                className="w-fit"
              >
                {sending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Send className="mr-2 h-4 w-4" />
                )}
                {sending ? t("sendingButton") : t("sendButton")}
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="font-display text-sm font-semibold uppercase tracking-wide">
              {t("recentHeading")}
            </h3>
            {results.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {t("emptyState")}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("columns.sentAt")}</TableHead>
                    <TableHead>{t("columns.token")}</TableHead>
                    <TableHead>{t("columns.status")}</TableHead>
                    <TableHead>{t("columns.error")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{formatDate(row.sentAt)}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {row.recipientToken ?? "—"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={statusVariant[row.status] ?? "outline"}
                        >
                          {statusLabel(row.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-xs truncate text-xs">
                        {row.errorMessage ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
