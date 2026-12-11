"use client";

import { useState } from "react";
import useSWR from "swr";
import { useTranslations } from "next-intl";
import { BookOpen, History, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import type { KnowledgeEntry } from "@dragons/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@dragons/ui/components/card";
import { Badge } from "@dragons/ui/components/badge";
import { Button } from "@dragons/ui/components/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@dragons/ui/components/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@dragons/ui/components/table";
import { api } from "@/lib/api";
import { queries } from "@/lib/swr-queries";
import { clubDayAnchor } from "@dragons/shared";
import { useFormatter } from "@/lib/use-formatter";
import { KnowledgeEntryDialog } from "./knowledge-entry-dialog";
import { KnowledgeAccessDialog } from "./knowledge-access-dialog";

/**
 * The club knowledge the assistant answers from (#434). Each entry's audience
 * is the access control: the assistant only ever sees the entries a member's
 * roles and teams admit.
 */
export function KnowledgeEntries() {
  const t = useTranslations();
  const format = useFormatter();
  const q = queries.knowledgeEntries();
  const { data, mutate } = useSWR(q.key, q.fetcher);
  const teamsQuery = queries.teams();
  const { data: teams } = useSWR(teamsQuery.key, teamsQuery.fetcher);

  // `undefined` = closed, `null` = create, an entry = edit.
  const [editing, setEditing] = useState<KnowledgeEntry | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<KnowledgeEntry | null>(null);
  const [viewingAccess, setViewingAccess] = useState<KnowledgeEntry | null>(null);

  const entries = data ?? [];
  const teamName = (teamId: number) => {
    const team = teams?.find((x) => x.teamId === teamId);
    return team ? (team.customName ?? team.nameShort ?? team.name) : `#${teamId}`;
  };

  async function confirmDelete() {
    if (!deleting) return;
    await api.assistant.deleteKnowledge(deleting.id);
    setDeleting(null);
    await mutate();
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>{t("assistantAdmin.knowledge.title")}</CardTitle>
        <Button size="sm" onClick={() => setEditing(null)}>
          <Plus className="mr-2 size-4" />
          {t("assistantAdmin.knowledge.add")}
        </Button>
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <BookOpen className="mb-2 size-8" />
            <p>{t("assistantAdmin.knowledge.empty")}</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("assistantAdmin.knowledge.fields.title")}</TableHead>
                <TableHead>{t("assistantAdmin.knowledge.fields.category")}</TableHead>
                <TableHead>{t("assistantAdmin.knowledge.audience")}</TableHead>
                <TableHead>{t("assistantAdmin.knowledge.fields.validUntil")}</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-2">
                      {entry.sensitive ? (
                        <Lock
                          className="size-4 text-muted-foreground"
                          aria-label={t("assistantAdmin.knowledge.fields.sensitive")}
                        />
                      ) : null}
                      {entry.title}
                    </span>
                  </TableCell>
                  <TableCell>{entry.category}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {entry.audienceRoles.length === 0 ? (
                        <Badge variant="secondary">{t("assistantAdmin.knowledge.everyone")}</Badge>
                      ) : (
                        entry.audienceRoles.map((role) => (
                          <Badge key={role} variant="secondary">
                            {t(`users.roles.${role}`)}
                          </Badge>
                        ))
                      )}
                      {entry.audienceTeamId !== null ? (
                        <Badge variant="outline">{teamName(entry.audienceTeamId)}</Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {entry.validUntil
                      ? format.dateTime(clubDayAnchor(entry.validUntil), "matchDate")
                      : t("assistantAdmin.knowledge.noExpiry")}
                  </TableCell>
                  <TableCell className="text-right">
                    {entry.sensitive ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("assistantAdmin.knowledge.access", { title: entry.title })}
                        onClick={() => setViewingAccess(entry)}
                      >
                        <History className="size-4" />
                      </Button>
                    ) : null}
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t("assistantAdmin.knowledge.edit", { title: entry.title })}
                      onClick={() => setEditing(entry)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t("assistantAdmin.knowledge.delete", { title: entry.title })}
                      onClick={() => setDeleting(entry)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {editing !== undefined ? (
        <KnowledgeEntryDialog
          key={editing?.id ?? "new"}
          entry={editing}
          teams={teams ?? []}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(undefined);
          }}
          onSaved={async () => {
            await mutate();
          }}
        />
      ) : null}

      {viewingAccess ? (
        <KnowledgeAccessDialog
          entry={viewingAccess}
          onOpenChange={(open) => {
            if (!open) setViewingAccess(null);
          }}
        />
      ) : null}

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("assistantAdmin.knowledge.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("assistantAdmin.knowledge.deleteBody", { title: deleting?.title ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void confirmDelete()}
            >
              {t("assistantAdmin.knowledge.deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
