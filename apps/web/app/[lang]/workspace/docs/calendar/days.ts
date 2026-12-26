import type { Doc } from "@megaui/core";
import { readOutline, type OutlineHit } from "../components/doc-discovery";

// ISO days are civil dates. Only the user's current day needs a local time zone.
export function isDay(key: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(key)) return false;
  const date = new Date(key);
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(key);
}

export function shiftDay(key: string, offset: number) {
  const date = new Date(key);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().split("T")[0]!;
}

export function shiftMonth(month: string, offset: number) {
  const date = new Date(month + "-01");
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function monthGrid(month: string) {
  const first = month + "-01";
  const start = (new Date(first).getUTCDay() + 6) % 7;
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const length = Math.ceil((start + last.getUTCDate()) / 7) * 7;
  return Array.from({ length }, (_, index) => shiftDay(first, index - start));
}

export function dailyIndex(docs: Doc[]) {
  const pages = new Map<string, Doc>();
  const references = new Map<string, OutlineHit[]>();
  const tasks = new Map<string, OutlineHit[]>();
  for (const doc of docs) {
    if (!isDay(doc.title)) continue;
    pages.set(doc.title, doc);
    references.set(doc.id, []);
    tasks.set(doc.title, []);
  }
  for (const hit of readOutline(docs).hits) {
    if (hit.task === false) tasks.get(hit.doc.title)?.push(hit);
    for (const id of hit.targets) if (id !== hit.doc.id) references.get(id)?.push(hit);
  }
  return { pages, references, tasks, days: [...pages.keys()].sort().reverse() };
}
