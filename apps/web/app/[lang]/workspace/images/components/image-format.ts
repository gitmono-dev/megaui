import type { ImageTagPlatform, ImagesText } from "../types";

export function interpolate(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in values ? String(values[key]) : `{${key}}`,
  );
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return "—";
  }
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${Number(value.toFixed(decimals))} ${units[idx]}`;
}

export function formatRelativeTime(
  iso: string | null | undefined,
  text: ImagesText,
  nowMs: number = Date.now(),
): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const diffSec = Math.max(0, Math.floor((nowMs - date.getTime()) / 1000));
  if (diffSec < 60) return text.justNow;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return interpolate(text.minutesAgo, { count: diffMin });
  }
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) {
    return diffHours <= 1
      ? text.hourAgo
      : interpolate(text.hoursAgo, { count: diffHours });
  }
  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 30) {
    return diffDays <= 1
      ? text.dayAgo
      : interpolate(text.daysAgo, { count: diffDays });
  }
  const diffMonths = Math.max(1, Math.round(diffDays / 30));
  return diffMonths <= 1
    ? text.monthAgo
    : interpolate(text.monthsAgo, { count: diffMonths });
}

export function formatExactDateTime(
  iso: string | null | undefined,
  locale: string,
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function shortDigest(digest: string | null | undefined): string {
  if (!digest) return "";
  const colonIdx = digest.indexOf(":");
  if (colonIdx === -1) return digest.slice(0, 12);
  const algo = digest.slice(0, colonIdx);
  const hash = digest.slice(colonIdx + 1);
  return `${algo}:${hash.slice(0, 12)}`;
}

export function formatPlatform(platform: ImageTagPlatform): string {
  const base = `${platform.os}/${platform.architecture}`;
  return platform.variant ? `${base}/${platform.variant}` : base;
}

export function buildPushCommand(
  registryHost: string | undefined,
  repository: string,
): string {
  const ref = registryHost ? `${registryHost}/${repository}` : repository;
  return `docker push ${ref}:tagname`;
}

export function buildPullCommand(
  registryHost: string | undefined,
  repository: string,
  tag: string | null | undefined,
): string {
  const ref = registryHost ? `${registryHost}/${repository}` : repository;
  return `docker pull ${ref}:${tag || "latest"}`;
}

export function buildPageNumbers(
  current: number,
  totalPages: number,
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);
  if (left > 2) pages.push("ellipsis");
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < totalPages - 1) pages.push("ellipsis");
  pages.push(totalPages);
  return pages;
}
