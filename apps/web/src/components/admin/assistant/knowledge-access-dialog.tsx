"use client";

import useSWR from "swr";
import { useTranslations } from "next-intl";
import type { KnowledgeEntry } from "@dragons/shared";
import { Badge } from "@dragons/ui/components/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@dragons/ui/components/dialog";
import { queries } from "@/lib/swr-queries";
import { useFormatter } from "@/lib/use-formatter";

/**
 * Who read a sensitive entry through the assistant (#436), refused attempts
 * included. The value itself is never part of the trail.
 */
export function KnowledgeAccessDialog({
  entry,
  onOpenChange,
}: {
  entry: KnowledgeEntry;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const q = queries.knowledgeAccess(entry.id);
  const { data } = useSWR(q.key, q.fetcher);
  const reads = data ?? [];

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("assistantAdmin.knowledge.accessTitle", { title: entry.title })}</DialogTitle>
          <DialogDescription>{t("assistantAdmin.knowledge.accessSubtitle")}</DialogDescription>
        </DialogHeader>
        {data && reads.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t("assistantAdmin.knowledge.accessEmpty")}
          </p>
        ) : (
          <ul className="max-h-96 space-y-2 overflow-y-auto">
            {reads.map((read, i) => (
              <li key={`${read.createdAt}-${i}`} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate">{read.userName ?? read.userId}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums text-muted-foreground">
                    {format.dateTime(new Date(read.createdAt), "syncTimestamp")}
                  </span>
                  <Badge variant={read.granted ? "secondary" : "destructive"}>
                    {t(read.granted ? "assistantAdmin.knowledge.granted" : "assistantAdmin.knowledge.refused")}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
