// Registry requests deliberately use Mega2's OCI read policy, not Web session
// cookies or privileged credentials. Only publicly readable data is returned.
import { z } from "zod";
import { MegaBadRequestError, MegaInternalError, MegaUnauthorizedError, resolveMega2BaseUrl } from "@megaui/engine";
import { registerMegaRoute } from "../dispatch";

const catalogSchema = z.object({ repositories: z.array(z.string()) });
const tagsSchema = z.object({ name: z.string(), tags: z.array(z.string()) });
const megaRepositorySummarySchema = z.object({
  name: z.string(),
  latest_tag: z.string().nullable(),
  last_pushed_at: z.string(),
  tag_count: z.number().int().nonnegative(),
  repository_size_bytes: z.number().int().nonnegative(),
});
const megaRepositoriesSchema = z.object({
  items: z.array(megaRepositorySummarySchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  per_page: z.number().int().positive(),
});
const megaTagPlatformSchema = z.object({
  os: z.string(),
  architecture: z.string(),
  variant: z.string().optional(),
  digest: z.string().optional(),
  size_bytes: z.number().int().nonnegative().optional(),
});
const megaTagMetadataSchema = z.object({
  tag: z.string(),
  digest: z.string(),
  pushed_at: z.string(),
  media_type: z.string().nullable().optional(),
  artifact_type: z.string(),
  size_bytes: z.number().int().nonnegative(),
  platforms: z.array(megaTagPlatformSchema),
});
const megaRepositoryDetailSchema = z.object({
  name: z.string(),
  latest_tag: z.string().nullable(),
  last_pushed_at: z.string(),
  repository_size_bytes: z.number().int().nonnegative(),
  tag_count: z.number().int().nonnegative(),
  tags: z.array(megaTagMetadataSchema),
  tags_total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  per_page: z.number().int().positive(),
});

const repositoryPattern = /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?:\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)*$/;

function parseOrigin(raw: string): URL {
  let origin: URL;
  try { origin = new URL(raw); } catch { throw new MegaInternalError("Invalid image registry configuration"); }
  if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new MegaInternalError("Invalid image registry configuration");
  }
  return origin;
}

function resolveRegistryHost(origin: URL): string {
  const publicBase = process.env.MEGA2_OCI_PUBLIC_URL?.trim();
  if (publicBase) {
    try {
      const publicUrl = new URL(publicBase);
      if (["http:", "https:"].includes(publicUrl.protocol) && !publicUrl.username && !publicUrl.password) {
        return publicUrl.host;
      }
    } catch {
      // Fall back to configured origin host if public URL is malformed.
    }
  }
  return origin.host;
}

function parsePositiveInt(raw: string | null, fallback: number, max: number, label: string): number {
  if (raw === null || raw.trim() === "") return fallback;
  if (!/^\d+$/.test(raw.trim())) throw new MegaBadRequestError(`Invalid ${label}`);
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) throw new MegaBadRequestError(`Invalid ${label}`);
  return Math.min(parsed, max);
}

async function isOciErrorResponse(response: Response): Promise<boolean> {
  if (response.headers.has("docker-distribution-api-version")) return true;
  return response.clone().json().then(
    (payload: unknown) => typeof payload === "object" && payload !== null && Array.isArray((payload as { errors?: unknown }).errors),
    () => false,
  );
}

async function fetchRegistry(url: URL): Promise<Response> {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new MegaInternalError("Image registry is unavailable");
  }
}

async function handleLegacyCatalog(origin: URL, searchParams: URLSearchParams) {
  const url = new URL("/v2/_catalog", origin);
  url.searchParams.set("n", "100");
  const query = searchParams.get("q");
  if (query) url.searchParams.set("q", query.slice(0, 255));
  const after = searchParams.get("after");
  if (after) url.searchParams.set("last", after);
  const response = await fetchRegistry(url);
  if (response.status === 401 || response.status === 403) throw new MegaUnauthorizedError("Image registry access is not available");
  if (response.status === 404) return { items: [], next: null, serviceDisabled: true };
  if (!response.ok) throw new MegaInternalError("Image registry is unavailable");
  const parsed = catalogSchema.safeParse(await response.json());
  if (!parsed.success) throw new MegaInternalError("Image registry returned an invalid response");
  const items = parsed.data.repositories;
  return { items, next: response.headers.has("link") ? items.at(-1) ?? null : null };
}

async function handleLegacyTags(origin: URL, repository: string, searchParams: URLSearchParams) {
  const url = new URL(`/v2/${repository}/tags/list`, origin);
  url.searchParams.set("n", "100");
  const after = searchParams.get("after");
  if (after) url.searchParams.set("last", after);
  const response = await fetchRegistry(url);
  if (response.status === 401 || response.status === 403) throw new MegaUnauthorizedError("Image registry access is not available");
  if (response.status === 404 && !(await isOciErrorResponse(response))) {
    return { items: [], next: null, serviceDisabled: true };
  }
  if (!response.ok) throw new MegaInternalError("Image registry is unavailable");
  const parsed = tagsSchema.safeParse(await response.json());
  if (!parsed.success) throw new MegaInternalError("Image registry returned an invalid response");
  const items = parsed.data.tags;
  return { items, next: response.headers.has("link") ? items.at(-1) ?? null : null };
}

registerMegaRoute({
  match: (method, segments) => method === "GET" && segments[0] === "images" && (segments.length === 1 || (segments.length === 2 && segments[1] === "tags")),
  handle: async ({ segments, searchParams }) => {
    const base = process.env.MEGA2_OCI_BASE_URL?.trim() || resolveMega2BaseUrl();
    const origin = parseOrigin(base);
    const registryHost = resolveRegistryHost(origin);

    if (segments.length === 1) {
      const wantsPaginated = searchParams.has("page") || searchParams.has("perPage");
      if (!wantsPaginated) {
        return handleLegacyCatalog(origin, searchParams);
      }

      const page = parsePositiveInt(searchParams.get("page"), 1, 10_000, "page");
      const perPage = parsePositiveInt(searchParams.get("perPage"), 10, 100, "perPage");
      const url = new URL("/v2/_mega/repositories", origin);
      url.searchParams.set("page", String(page));
      url.searchParams.set("per_page", String(perPage));
      const query = searchParams.get("q")?.trim();
      if (query) url.searchParams.set("q", query.slice(0, 255));

      const response = await fetchRegistry(url);
      if (response.status === 401 || response.status === 403) throw new MegaUnauthorizedError("Image registry access is not available");
      if (response.status === 404) {
        const legacy = await handleLegacyCatalog(origin, searchParams);
        if ("serviceDisabled" in legacy && legacy.serviceDisabled) return legacy;
        const start = (page - 1) * perPage;
        const slice = legacy.items.slice(start, start + perPage);
        return {
          items: slice,
          repositories: slice.map(name => ({
            name,
            latestTag: null,
            lastPushedAt: null,
            tagCount: null,
            repositorySizeBytes: null,
          })),
          total: legacy.items.length,
          page,
          perPage,
          next: start + slice.length < legacy.items.length ? slice.at(-1) ?? null : legacy.next,
          registryHost,
        };
      }
      if (!response.ok) throw new MegaInternalError("Image registry is unavailable");
      const parsed = megaRepositoriesSchema.safeParse(await response.json());
      if (!parsed.success) throw new MegaInternalError("Image registry returned an invalid response");
      const data = parsed.data;
      const items = data.items.map(item => item.name);
      return {
        items,
        repositories: data.items.map(item => ({
          name: item.name,
          latestTag: item.latest_tag,
          lastPushedAt: item.last_pushed_at,
          tagCount: item.tag_count,
          repositorySizeBytes: item.repository_size_bytes,
        })),
        total: data.total,
        page: data.page,
        perPage: data.per_page,
        next: data.page * data.per_page < data.total ? items.at(-1) ?? null : null,
        registryHost,
      };
    }

    const repository = searchParams.get("repository") ?? "";
    if (!repositoryPattern.test(repository) || repository.length > 255) {
      throw new MegaBadRequestError("Invalid image repository");
    }

    const wantsDetail = searchParams.get("detail") === "1";
    if (!wantsDetail) {
      return handleLegacyTags(origin, repository, searchParams);
    }

    const page = parsePositiveInt(searchParams.get("page"), 1, 10_000, "page");
    const perPage = parsePositiveInt(searchParams.get("perPage"), 20, 100, "perPage");
    const url = new URL("/v2/_mega/repository", origin);
    url.searchParams.set("name", repository);
    url.searchParams.set("page", String(page));
    url.searchParams.set("per_page", String(perPage));
    const query = searchParams.get("q")?.trim();
    if (query) url.searchParams.set("q", query.slice(0, 255));

    const response = await fetchRegistry(url);
    if (response.status === 401 || response.status === 403) throw new MegaUnauthorizedError("Image registry access is not available");
    if (response.status === 404) {
      if (await isOciErrorResponse(response)) {
        throw new MegaInternalError("Image registry is unavailable");
      }
      const legacy = await handleLegacyTags(origin, repository, searchParams);
      if ("serviceDisabled" in legacy && legacy.serviceDisabled) return legacy;
      const filtered = query
        ? legacy.items.filter(tag => tag.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
        : legacy.items;
      const start = (page - 1) * perPage;
      const slice = filtered.slice(start, start + perPage);
      return {
        name: repository,
        latestTag: legacy.items[0] ?? null,
        lastPushedAt: null,
        repositorySizeBytes: null,
        tagCount: legacy.items.length,
        items: slice,
        tags: slice.map(tag => ({
          tag,
          digest: "",
          pushedAt: null,
          mediaType: null,
          artifactType: "Image",
          sizeBytes: null,
          platforms: [],
        })),
        total: filtered.length,
        page,
        perPage,
        next: start + slice.length < filtered.length ? slice.at(-1) ?? null : legacy.next,
        registryHost,
      };
    }
    if (!response.ok) throw new MegaInternalError("Image registry is unavailable");
    const parsed = megaRepositoryDetailSchema.safeParse(await response.json());
    if (!parsed.success) throw new MegaInternalError("Image registry returned an invalid response");
    const data = parsed.data;
    const items = data.tags.map(tag => tag.tag);
    return {
      name: data.name,
      latestTag: data.latest_tag,
      lastPushedAt: data.last_pushed_at,
      repositorySizeBytes: data.repository_size_bytes,
      tagCount: data.tag_count,
      items,
      tags: data.tags.map(tag => ({
        tag: tag.tag,
        digest: tag.digest,
        pushedAt: tag.pushed_at,
        mediaType: tag.media_type ?? null,
        artifactType: tag.artifact_type,
        sizeBytes: tag.size_bytes,
        platforms: tag.platforms.map(platform => ({
          os: platform.os,
          architecture: platform.architecture,
          ...(platform.variant ? { variant: platform.variant } : {}),
          ...(platform.digest ? { digest: platform.digest } : {}),
          ...(platform.size_bytes !== undefined ? { sizeBytes: platform.size_bytes } : {}),
        })),
      })),
      total: data.tags_total,
      page: data.page,
      perPage: data.per_page,
      next: data.page * data.per_page < data.tags_total ? items.at(-1) ?? null : null,
      registryHost,
    };
  },
});
