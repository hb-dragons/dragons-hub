"use client";

import { useState } from "react";
import useSWR from "swr";
import { useTranslations } from "next-intl";
import { MessageCircleQuestion } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@dragons/ui/components/card";
import { Badge } from "@dragons/ui/components/badge";
import { Button } from "@dragons/ui/components/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@dragons/ui/components/table";
import { queries } from "@/lib/swr-queries";
import { useFormatter } from "@/lib/use-formatter";
import { UNANSWERED_PAGE_SIZE } from "./page-size";

/**
 * The questions the club assistant reported it could not answer, newest first:
 * the backlog for writing knowledge entries. Rows are anonymous, so there is
 * nobody to show per question.
 */
export function UnansweredQuestions() {
  const t = useTranslations("assistantAdmin");
  const format = useFormatter();
  const [offset, setOffset] = useState(0);
  const q = queries.chatbotUnanswered(UNANSWERED_PAGE_SIZE, offset);
  const { data } = useSWR(q.key, q.fetcher, { keepPreviousData: true });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>{t("listTitle")}</CardTitle>
        {total > 0 && (
          <span className="text-sm text-muted-foreground tabular-nums">
            {t("range", {
              from: offset + 1,
              to: offset + items.length,
              total,
            })}
          </span>
        )}
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <MessageCircleQuestion className="mb-2 h-8 w-8" />
            <p>{t("empty")}</p>
          </div>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-44">{t("columns.asked")}</TableHead>
                  <TableHead>{t("columns.question")}</TableHead>
                  <TableHead className="w-56">{t("columns.tools")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id} className="hover:bg-surface-high">
                    <TableCell className="align-top tabular-nums text-muted-foreground">
                      {format.dateTime(new Date(item.createdAt), "full")}
                    </TableCell>
                    <TableCell className="whitespace-pre-wrap align-top">{item.question}</TableCell>
                    <TableCell className="align-top">
                      {item.toolNames.length === 0 ? (
                        <span className="text-muted-foreground">{t("noTools")}</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {item.toolNames.map((name, i) => (
                            <Badge key={`${name}-${i}`} variant="outline">
                              {name}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {total > UNANSWERED_PAGE_SIZE && (
              <div className="mt-4 flex justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - UNANSWERED_PAGE_SIZE))}
                >
                  {t("previous")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={offset + UNANSWERED_PAGE_SIZE >= total}
                  onClick={() => setOffset(offset + UNANSWERED_PAGE_SIZE)}
                >
                  {t("next")}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
