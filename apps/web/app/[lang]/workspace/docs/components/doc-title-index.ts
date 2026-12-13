import { queryOptions } from "@tanstack/react-query";
import type { TitleIndexEntry } from "@megaui/core";
import { megaGet, megaQueryKeys } from "@megaui/ui/query";

export function docTitleIndex(userId?: string) {
  return queryOptions({
    queryKey: [...megaQueryKeys.titleIndex(), userId ?? null],
    queryFn: () => megaGet<readonly TitleIndexEntry[]>(["docs", "title-index"]),
    staleTime: 15_000,
    retry: false,
  });
}

export function pageTitles(entries: readonly TitleIndexEntry[]) {
  const titles = new Map<string, string>();
  for (const entry of entries) {
    if (entry.kind === "doc" && entry.targetId) titles.set(entry.targetId, entry.targetTitle);
  }
  return Object.assign(titles, { complete: true });
}
