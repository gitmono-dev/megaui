"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { megaGet } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import { ImageRepoDetail } from "./components/image-repo-detail";
import { ImageRepoList } from "./components/image-repo-list";
import styles from "./images.module.css";
import type {
  ImageDetailTab,
  ImageRepositoryDetailResponse,
  ImageRepositorySummary,
  ImagesListResponse,
} from "./types";

const DEFAULT_LIST_PER_PAGE = 10;
const DEFAULT_TAGS_PER_PAGE = 10;
const GENERAL_PREVIEW_TAG_LIMIT = 5;

function readInitialSelection(): { repository: string | null; tab: ImageDetailTab } {
  if (typeof window === "undefined") {
    return { repository: null, tab: "general" };
  }
  const params = new URLSearchParams(window.location.search);
  const repo = params.get("repo")?.trim() || null;
  const tab = params.get("tab") === "tags" ? "tags" : "general";
  return { repository: repo, tab };
}

function syncUrlSelection(repository: string | null, tab: ImageDetailTab) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (repository) {
    url.searchParams.set("repo", repository);
    if (tab === "tags") {
      url.searchParams.set("tab", "tags");
    } else {
      url.searchParams.delete("tab");
    }
  } else {
    url.searchParams.delete("repo");
    url.searchParams.delete("tab");
  }
  window.history.replaceState(null, "", url.toString());
}

export default function ImagesPage() {
  const { t, locale } = useTranslation();
  const text = t.workspace.images;

  const [repository, setRepository] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ImageDetailTab>("general");

  // List state
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(DEFAULT_LIST_PER_PAGE);
  const [legacyExtraItems, setLegacyExtraItems] = useState<string[]>([]);
  const [legacyNextCursor, setLegacyNextCursor] = useState<string | null>(null);
  const [legacyCursorLoaded, setLegacyCursorLoaded] = useState(false);
  const [isFetchingLegacyMore, setIsFetchingLegacyMore] = useState(false);

  // Detail state
  const [tagSearch, setTagSearch] = useState("");
  const [tagsPage, setTagsPage] = useState(1);
  const [tagsPerPage, setTagsPerPage] = useState(DEFAULT_TAGS_PER_PAGE);

  useEffect(() => {
    const initial = readInitialSelection();
    if (initial.repository) {
      setRepository(initial.repository);
      setActiveTab(initial.tab);
    }
  }, []);

  const listQuery = useQuery({
    queryKey: ["mega", "images", "list", search, page, perPage],
    enabled: repository === null,
    placeholderData: keepPreviousData,
    queryFn: () =>
      megaGet<ImagesListResponse>(["images"], {
        page: String(page),
        perPage: String(perPage),
        ...(search.trim() ? { q: search.trim() } : {}),
      }),
  });

  const detailPage = activeTab === "general" ? 1 : tagsPage;
  const detailPerPage = activeTab === "general" ? GENERAL_PREVIEW_TAG_LIMIT : tagsPerPage;
  const detailSearch = activeTab === "general" ? "" : tagSearch.trim();

  const detailQuery = useQuery({
    queryKey: ["mega", "images", "detail", repository, detailSearch, detailPage, detailPerPage],
    enabled: repository !== null,
    placeholderData: keepPreviousData,
    queryFn: () =>
      megaGet<ImageRepositoryDetailResponse>(["images", "tags"], {
        repository: repository ?? "",
        detail: "1",
        page: String(detailPage),
        perPage: String(detailPerPage),
        ...(detailSearch ? { q: detailSearch } : {}),
      }),
  });

  const isPaginatedMode = Boolean(
    listQuery.data &&
      (listQuery.data.repositories !== undefined || listQuery.data.total !== undefined),
  );

  const listRepositories = useMemo<ImageRepositorySummary[]>(() => {
    const data = listQuery.data;
    if (!data) return [];
    if (data.repositories) return data.repositories;
    const combined = [...data.items, ...legacyExtraItems];
    const seen = new Set<string>();
    const deduped: ImageRepositorySummary[] = [];
    for (const name of combined) {
      if (seen.has(name)) continue;
      seen.add(name);
      deduped.push({
        name,
        latestTag: null,
        lastPushedAt: null,
        tagCount: null,
        repositorySizeBytes: null,
      });
    }
    return deduped;
  }, [legacyExtraItems, listQuery.data]);

  const effectiveLegacyNext = legacyCursorLoaded
    ? legacyNextCursor
    : (listQuery.data?.next ?? null);

  const handleSearchChange = useCallback((next: string) => {
    setSearch(next);
    setPage(1);
    setLegacyExtraItems([]);
    setLegacyNextCursor(null);
    setLegacyCursorLoaded(false);
  }, []);

  const handlePerPageChange = useCallback((nextPerPage: number) => {
    setPerPage(nextPerPage);
    setPage(1);
  }, []);

  const handleLoadMoreLegacy = useCallback(async () => {
    if (!effectiveLegacyNext || isFetchingLegacyMore) return;
    setIsFetchingLegacyMore(true);
    try {
      const nextPage = await megaGet<ImagesListResponse>(["images"], {
        ...(search.trim() ? { q: search.trim() } : {}),
        after: effectiveLegacyNext,
      });
      setLegacyExtraItems((prev) => [...prev, ...nextPage.items]);
      setLegacyNextCursor(nextPage.next ?? null);
      setLegacyCursorLoaded(true);
    } finally {
      setIsFetchingLegacyMore(false);
    }
  }, [effectiveLegacyNext, isFetchingLegacyMore, search]);

  const handleSelectRepository = useCallback((repoName: string) => {
    setRepository(repoName);
    setActiveTab("general");
    setTagSearch("");
    setTagsPage(1);
    syncUrlSelection(repoName, "general");
  }, []);

  const handleBackToList = useCallback(() => {
    setRepository(null);
    setActiveTab("general");
    setTagSearch("");
    setTagsPage(1);
    syncUrlSelection(null, "general");
  }, []);

  const handleTabChange = useCallback(
    (tab: ImageDetailTab) => {
      setActiveTab(tab);
      setTagsPage(1);
      syncUrlSelection(repository, tab);
    },
    [repository],
  );

  const handleTagSearchChange = useCallback((next: string) => {
    setTagSearch(next);
    setTagsPage(1);
  }, []);

  const handleTagsPerPageChange = useCallback((nextPerPage: number) => {
    setTagsPerPage(nextPerPage);
    setTagsPage(1);
  }, []);

  return (
    <main data-mega-images="page" className={styles.page}>
      {repository ? (
        <ImageRepoDetail
          repository={repository}
          text={text}
          locale={locale}
          activeTab={activeTab}
          onTabChange={handleTabChange}
          onBack={handleBackToList}
          detail={detailQuery.data}
          tagSearch={tagSearch}
          onTagSearchChange={handleTagSearchChange}
          tagsPage={tagsPage}
          tagsPerPage={tagsPerPage}
          onTagsPageChange={setTagsPage}
          onTagsPerPageChange={handleTagsPerPageChange}
          isPending={detailQuery.isPending}
          isFetching={detailQuery.isFetching}
          isError={detailQuery.isError}
          serviceDisabled={Boolean(detailQuery.data?.serviceDisabled)}
          onRetry={() => void detailQuery.refetch()}
        />
      ) : (
        <ImageRepoList
          text={text}
          locale={locale}
          search={search}
          onSearchChange={handleSearchChange}
          repositories={listRepositories}
          total={listQuery.data?.total}
          page={page}
          perPage={perPage}
          isPaginatedMode={isPaginatedMode}
          isPending={listQuery.isPending}
          isFetching={listQuery.isFetching}
          isError={listQuery.isError}
          serviceDisabled={Boolean(listQuery.data?.serviceDisabled)}
          hasLegacyMore={!isPaginatedMode && Boolean(effectiveLegacyNext)}
          isFetchingLegacyMore={isFetchingLegacyMore}
          onRetry={() => void listQuery.refetch()}
          onPageChange={setPage}
          onPerPageChange={handlePerPageChange}
          onLoadMoreLegacy={() => void handleLoadMoreLegacy()}
          onSelectRepository={handleSelectRepository}
        />
      )}
    </main>
  );
}
