"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { ROLE_NAMES } from "@dragons/shared";
import type { KnowledgeEntry, OwnClubTeam, RoleName } from "@dragons/shared";
import { Button } from "@dragons/ui/components/button";
import { Checkbox } from "@dragons/ui/components/checkbox";
import { DatePicker } from "@dragons/ui/components/date-picker";
import { Input } from "@dragons/ui/components/input";
import { Label } from "@dragons/ui/components/label";
import { Switch } from "@dragons/ui/components/switch";
import { Textarea } from "@dragons/ui/components/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@dragons/ui/components/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@dragons/ui/components/dialog";
import { api } from "@/lib/api";

/**
 * The editor for one knowledge entry. `entry === null` opens it as a create
 * form. The audience is what decides who the assistant tells: no roles means
 * every signed-in member, a team narrows it to that team's staff.
 */
export interface KnowledgeEntryDialogProps {
  entry: KnowledgeEntry | null;
  teams: OwnClubTeam[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}

/** Radix Select cannot hold an empty value, so "no team" has its own token. */
const NO_TEAM = "none";

/** The editable fields of an entry: the create body, and a full patch. */
type KnowledgeDraft = Omit<KnowledgeEntry, "id" | "updatedBy" | "updatedAt">;

function toDraft(entry: KnowledgeEntry | null): KnowledgeDraft {
  return {
    title: entry?.title ?? "",
    body: entry?.body ?? "",
    category: entry?.category ?? "",
    audienceRoles: entry?.audienceRoles ?? [],
    audienceTeamId: entry?.audienceTeamId ?? null,
    sensitive: entry?.sensitive ?? false,
    validUntil: entry?.validUntil ?? null,
  };
}

export function KnowledgeEntryDialog({
  entry,
  teams,
  open,
  onOpenChange,
  onSaved,
}: KnowledgeEntryDialogProps) {
  const t = useTranslations();
  const [draft, setDraft] = useState<KnowledgeDraft>(() => toDraft(entry));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const complete =
    draft.title.trim() !== "" && draft.body.trim() !== "" && draft.category.trim() !== "";

  function set<K extends keyof KnowledgeDraft>(key: K, value: KnowledgeDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function toggleRole(role: RoleName, on: boolean) {
    set(
      "audienceRoles",
      on ? [...draft.audienceRoles, role] : draft.audienceRoles.filter((r) => r !== role),
    );
  }

  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      if (entry === null) await api.assistant.createKnowledge(draft);
      else await api.assistant.updateKnowledge(entry.id, draft);
      await onSaved();
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {entry === null
              ? t("assistantAdmin.knowledge.createTitle")
              : t("assistantAdmin.knowledge.editTitle")}
          </DialogTitle>
          <DialogDescription>{t("assistantAdmin.knowledge.dialogSubtitle")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="knowledge-title">{t("assistantAdmin.knowledge.fields.title")}</Label>
              <Input
                id="knowledge-title"
                value={draft.title}
                maxLength={200}
                disabled={saving}
                onChange={(e) => set("title", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="knowledge-category">
                {t("assistantAdmin.knowledge.fields.category")}
              </Label>
              <Input
                id="knowledge-category"
                value={draft.category}
                maxLength={60}
                disabled={saving}
                onChange={(e) => set("category", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="knowledge-body">{t("assistantAdmin.knowledge.fields.body")}</Label>
            <Textarea
              id="knowledge-body"
              rows={8}
              value={draft.body}
              maxLength={20_000}
              disabled={saving}
              onChange={(e) => set("body", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t("assistantAdmin.knowledge.bodyHint")}
            </p>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              {t("assistantAdmin.knowledge.fields.roles")}
            </legend>
            <p className="text-xs text-muted-foreground">
              {t("assistantAdmin.knowledge.rolesHint")}
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              {ROLE_NAMES.map((role) => (
                <label key={role} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={draft.audienceRoles.includes(role)}
                    disabled={saving}
                    onCheckedChange={(on) => toggleRole(role, on === true)}
                  />
                  {t(`users.roles.${role}`)}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="knowledge-team">{t("assistantAdmin.knowledge.fields.team")}</Label>
              <Select
                value={draft.audienceTeamId === null ? NO_TEAM : String(draft.audienceTeamId)}
                disabled={saving}
                onValueChange={(v) => set("audienceTeamId", v === NO_TEAM ? null : Number(v))}
              >
                <SelectTrigger id="knowledge-team" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_TEAM}>{t("assistantAdmin.knowledge.noTeam")}</SelectItem>
                  {teams.map((team) => (
                    <SelectItem key={team.teamId} value={String(team.teamId)}>
                      {team.customName ?? team.nameShort ?? team.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {t("assistantAdmin.knowledge.teamHint")}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="knowledge-valid-until">
                {t("assistantAdmin.knowledge.fields.validUntil")}
              </Label>
              <DatePicker
                id="knowledge-valid-until"
                disabled={saving}
                value={draft.validUntil}
                onChange={(v) => set("validUntil", v)}
                placeholder={t("assistantAdmin.knowledge.noExpiry")}
              />
            </div>
          </div>

          <label className="flex items-start gap-3 text-sm">
            <Switch
              checked={draft.sensitive}
              disabled={saving}
              onCheckedChange={(on) => set("sensitive", on)}
              aria-label={t("assistantAdmin.knowledge.fields.sensitive")}
            />
            <span>
              <span className="font-medium">{t("assistantAdmin.knowledge.fields.sensitive")}</span>
              <span className="block text-xs text-muted-foreground">
                {t("assistantAdmin.knowledge.sensitiveHint")}
              </span>
            </span>
          </label>

          {failed ? (
            <p className="text-xs text-destructive">{t("assistantAdmin.knowledge.saveFailed")}</p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button disabled={saving || !complete} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
