import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { SWRConfig } from "swr";
import { can } from "@dragons/shared";
import type { ChatbotUnansweredList } from "@dragons/shared";
import { getServerSession } from "@/lib/auth-server";
import { getServerApi } from "@/lib/api.server";
import { makeQueries } from "@/lib/swr-queries";
import { PageHeader } from "@/components/admin/shared/page-header";
import { PageError } from "@/components/admin/shared/page-error";
import { UnansweredQuestions } from "@/components/admin/assistant/unanswered-questions";
import { KnowledgeEntries } from "@/components/admin/assistant/knowledge-entries";
import { UNANSWERED_PAGE_SIZE } from "@/components/admin/assistant/page-size";

export default async function AssistantPage() {
  const session = await getServerSession();
  // The endpoint is behind settings:update; below that the page would only 403.
  if (!can(session?.user ?? null, "settings", "update")) notFound();

  const t = await getTranslations();
  const q = makeQueries(await getServerApi()).chatbotUnanswered(UNANSWERED_PAGE_SIZE, 0);
  let data: ChatbotUnansweredList | null = null;
  let error: string | null = null;
  try {
    data = await q.fetcher();
  } catch (e) {
    error = e instanceof Error ? e.message : "Failed to connect to API";
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t("assistantAdmin.title")} subtitle={t("assistantAdmin.subtitle")} />
      {error ? (
        <PageError message={error} />
      ) : (
        <SWRConfig value={{ fallback: { [q.key]: data } }}>
          <KnowledgeEntries />
          <UnansweredQuestions />
        </SWRConfig>
      )}
    </div>
  );
}
