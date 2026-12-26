import type { OutlineHit } from "./doc-discovery";
import { localDateKey } from "./doc-discovery";

export function calculate(expression: string): number | null {
  if (expression.length > 256) return null;
  const tokens = expression.match(/(?:\d+(?:\.\d*)?|\.\d+)|[^\s]/g) ?? [];
  let i = 0;
  function expressionAt(priority = 0): number {
    const token = tokens[i++];
    let n: number;
    if (token === "(") {
      n = expressionAt();
      if (tokens[i++] !== ")") return NaN;
    } else if (token === "-" || token === "+") n = (token === "-" ? -1 : 1) * expressionAt(3);
    else if (token && /^[\d.]/.test(token)) n = Number(token);
    else return NaN;
    while (i < tokens.length) {
      const op = tokens[i]!;
      const next = op === "*" || op === "/" ? 2 : op === "+" || op === "-" ? 1 : 0;
      if (next <= priority) break;
      i++;
      const other = expressionAt(next);
      n = op === "*" ? n * other : op === "/" ? n / other : op === "+" ? n + other : n - other;
    }
    return n;
  }
  const result = expressionAt();
  return i === tokens.length && Number.isFinite(result) ? result : null;
}

type Predicate = (hit: OutlineHit) => boolean;
const lower = (text: string) => text.trim().toLowerCase();
export function calendarDay(input: string, base?: Date): string | null {
  const names: Record<string,string> = {"今天":"today","昨天":"yesterday","明天":"tomorrow","下周":"next week","上周":"last week","下个月":"next month","上个月":"last month"};
  const term = names[input.trim()] ?? lower(input).replace(/^\[\[|\]\]$/g, "");
  const iso = /^(\d{4})-(\d\d)-(\d\d)$/.exec(term);
  const english = /^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,\s+(\d{4})$/.exec(term);
  if (iso || english) {
    const year = Number(iso?.[1] ?? english?.[3]);
    const month = iso
      ? Number(iso[2]) - 1
      : "january february march april may june july august september october november december"
          .split(" ")
          .indexOf(english![1]!);
    const day = Number(iso?.[3] ?? english?.[2]);
    const date = new Date(year, month, day, 12);
    if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day)
      return null;
    return localDateKey(date);
  }
  if (!base) return null;
  const date = new Date(base);
  date.setHours(12, 0, 0, 0);
  if (term === "next month" || term === "last month") {
    const day = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + (term === "next month" ? 1 : -1));
    date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
  } else {
    const delta = new Map([
      ["today", 0],
      ["yesterday", -1],
      ["tomorrow", 1],
      ["last week", -7],
      ["next week", 7],
    ]).get(term);
    if (delta === undefined) return null;
    date.setDate(date.getDate() + delta);
  }
  return localDateKey(date);
}

export function compileQuery(
  input: string,
  titles: Map<string, string>,
  currentTitle = "",
): Predicate | null {
  const today = calendarDay(currentTitle);
  const base = today ? new Date(today + "T12:00:00") : new Date();
  const inRange = (hit: OutlineHit, first?: string, last?: string) => {
    const days = [
      hit.doc.title,
      ...[...hit.targets, ...hit.inherited].map((id) => titles.get(id) ?? ""),
    ]
      .map((title) => calendarDay(title))
      .filter((day) => day !== null);
    if (!days.length) days.push(localDateKey(new Date(hit.doc.createdAt)));
    return days.some((day) => (!first || first <= day) && (!last || day <= last));
  };
  if (!input.trim() || input.length > 1024) return null;
  const tokens = input.match(/\(\([\w-]+\)\)|\[\[[^\]]+\]\]|"[^"]*"|[{}()]|[^\s{}()[\]"]+/gu) ?? [];
  if (tokens.join("").replace(/\s/g, "") !== input.replace(/\s/g, "") || tokens.length > 100)
    return null;
  let index = 0;
  function parse(depth: number, stop: string, operator = "and"): Predicate | null {
    if (depth > 8) return null;
    const conditions: Predicate[] = [];
    while (index < tokens.length && tokens[index] !== stop) {
      const term = tokens[index++]!;
      const name = lower(term);
      if (term === "}" || term === ")") return null;
      if (term === "{" || term === "(") {
        const head = lower(tokens[index] ?? "").replace(/:$/, "");
        const op = ["and", "or", "not"].includes(head) ? head : "and";
        if (["and", "or", "not"].includes(head)) index++;
        const nested = parse(depth + 1, term === "{" ? "}" : ")", op);
        if (!nested) return null;
        conditions.push(nested);
        continue;
      }
      if (name === "and" || name === "and:") continue;
      if (name === "or" || name === "or:") {
        operator = "or";
        continue;
      }
      if (name === "todo" || name === "done" || name === "[[todo]]" || name === "[[done]]") {
        conditions.push((hit) => hit.task === name.includes("done"));
        continue;
      }
      if (name === "between:" || name === "between") {
        const first = calendarDay(tokens[index++] ?? "", base);
        const last = calendarDay(tokens[index++] ?? "", base);
        if (!first || !last || last < first) return null;
        conditions.push((hit) => inRange(hit, first, last));
        continue;
      }
      if (name.startsWith("((")) {
        const target = "block:" + term.slice(2, -2);
        conditions.push((hit) => hit.targets.has(target) || hit.inherited.has(target));
        continue;
      }
      if (name.startsWith("[[")) {
        const page = term.slice(2, -2);
        conditions.push((hit) =>
          [...hit.targets, ...hit.inherited].some((id) => titles.get(id) === page),
        );
        continue;
      }
      const [field, ...rest] = name.split(":");
      if (field && ["by", "created-by", "edited-by", "page", "after", "before"].includes(field)) {
        const value = lower(rest.join(":") || tokens[index++] || "").replace(
          /^(?:@|"|\[\[)|(?:"|\]\])$/g,
          "",
        );
        if (!value) return null;
        if (field === "after" || field === "before") {
          const boundary = calendarDay(value, base);
          if (!boundary) return null;
          conditions.push((hit) =>
            field === "after" ? inRange(hit, boundary) : inRange(hit, undefined, boundary),
          );
          continue;
        }
        conditions.push((hit) => {
          const doc = hit.doc;
          if (field === "page") return lower(doc.title) === value;
          const authors = field === "edited-by" ? [] : [doc.author];
          if (field !== "created-by") authors.push(...doc.versions.map((v) => v.author));
          return authors.some((author) =>
            [author.id, author.username, author.displayName].some(
              (item) => item && lower(item) === value,
            ),
          );
        });
        continue;
      }
      if (name.includes("::")) {
        const [key, ...tail] = name.split("::");
        const value = lower(tail.join("::") || tokens[index++] || "").replace(/^"|"$/g, "");
        conditions.push((hit) => {
          const [property, ...content] = hit.text.split("::");
          return (
            content.length > 0 &&
            lower(property!) === key &&
            lower(content.join("::")).includes(value)
          );
        });
        continue;
      }
      if (/[{}:[\]]/.test(name)) return null;
      conditions.push((hit) => lower(hit.text).includes(name.replace(/^"|"$/g, "")));
    }
    if (!conditions.length || (stop && tokens[index++] !== stop)) return null;
    if (operator === "or") return (hit) => conditions.some((test) => test(hit));
    if (operator === "not") return (hit) => !conditions.some((test) => test(hit));
    return (hit) => conditions.every((test) => test(hit));
  }
  return parse(0, "");
}

export function queryHits(
  query: string,
  rows: OutlineHit[],
  titles: Map<string, string>,
  currentTitle?: string,
) {
  const predicate = compileQuery(query, titles, currentTitle);
  return predicate
    ? rows.filter((hit) => !/^\{\{\s*(?:query|\[\[query\]\])\s*:/i.test(hit.text) && predicate(hit))
    : null;
}

export function localMedia(raw: string, origin: string) {
  try {
    const url = new URL(raw.trim(), origin);
    if (url.origin !== origin || url.username || url.password || !/^https?:$/.test(url.protocol))
      return null;
    if (
      !url.pathname.startsWith("/api/attachments/") &&
      !url.pathname.startsWith("/uploads/") &&
      !url.pathname.startsWith("/attachments/")
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}
