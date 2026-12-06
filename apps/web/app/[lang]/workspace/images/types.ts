import type { Translations } from "@megaui/i18n";

export type ImagesText = Translations["workspace"]["images"];

export interface ImageRepositorySummary {
  name: string;
  latestTag: string | null;
  lastPushedAt: string | null;
  tagCount: number | null;
  repositorySizeBytes: number | null;
}

export interface ImagesListResponse {
  items: string[];
  repositories?: ImageRepositorySummary[];
  total?: number;
  page?: number;
  perPage?: number;
  next: string | null;
  registryHost?: string;
  serviceDisabled?: boolean;
}

export interface ImageTagPlatform {
  os: string;
  architecture: string;
  variant?: string;
  digest?: string;
  sizeBytes?: number;
}

export interface ImageTagMetadata {
  tag: string;
  digest: string;
  pushedAt: string | null;
  mediaType: string | null;
  artifactType: string;
  sizeBytes: number | null;
  platforms: ImageTagPlatform[];
}

export interface ImageRepositoryDetailResponse {
  name?: string;
  latestTag?: string | null;
  lastPushedAt?: string | null;
  repositorySizeBytes?: number | null;
  tagCount?: number | null;
  items: string[];
  tags?: ImageTagMetadata[];
  total?: number;
  page?: number;
  perPage?: number;
  next: string | null;
  registryHost?: string;
  serviceDisabled?: boolean;
}

export type ImageDetailTab = "general" | "tags";
