import { describe, it, expect } from "vitest";
import { copyIds, copyOutline, outlineTemplates, importPages, type Doc } from "@megaui/core";
import {
  localDateKey,
  readOutline,
  matchBlocks,
} from "@/app/[lang]/workspace/docs/components/doc-discovery";
import {
  calculate,
  compileQuery,
  queryHits,
  localMedia,
} from "@/app/[lang]/workspace/docs/components/doc-query";
import {
  dailyIndex,
  isDay,
  monthGrid,
  shiftDay,
  shiftMonth,
} from "@/app/[lang]/workspace/docs/calendar/days";
import { neighborhood } from "@/app/[lang]/workspace/docs/graph/components/neighborhood";

const text = (text: string, format = 0) => ({ type: "text", format, text, version: 1 });
const block = (blockId: string, ...children: unknown[]) => ({
  type: "mega-block",
  version: 1,
  blockId,
  children,
});
const ref = (targetId: string) => ({
  type: "mega-ref",
  version: 1,
  ref: { kind: "doc", targetId, targetTitle: "Must not leak" },
});
const body = (...children: unknown[]) => JSON.stringify({ root: { type: "root", children } });
const page = (id: string, title: string, body: string) =>
  ({
    id,
    title,
    body,
    createdAt: new Date(2026, 11, 12, 12).toISOString(),
    author: { username: "owner" },
    versions: [{ author: { username: "writer" } }],
  }) as unknown as Doc;

describe("document discovery", () => {
  it("uses local dates across the midnight and year boundaries", () => {
    expect(localDateKey(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
    expect(localDateKey(new Date(2026, 11, 31, 24, 0))).toBe("2027-01-01");
  });
  it("keeps the readable title, excludes hidden titles and code and counts references per occurrence", () => {
    const a = page(
      "a",
      "A",
      body(
        block(
          "1",
          text("正文 hello"),
          ref("b"),
          ref("b"),
          ref("missing"),
          block("2", text("Secret", 16)),
        ),
        { ...block("3", text("Secret")), type: "mega-code-block" },
      ),
    );
    const result = readOutline([a, page("b", "Renamed", body(block("4", text("日记 Test"))))]);
    expect(result.mentions.get("b")).toBe(2);
    expect(result.words.get("b")).toBe(3);
    expect(result.mentions.has("missing")).toBe(false);
    for (const q of ["Secret", "Must not leak"])
      expect(matchBlocks(result.hits, q)).toHaveLength(0);
    expect(matchBlocks(result.hits, "renamed").map((x) => x.id)).toEqual(["1"]);
    expect(result.hits.find((x) => x.id === "2")?.path).toEqual(["正文 helloRenamedRenamed"]);
  });
  it("combines ancestor page references with tasks, property, creator, snapshot author and local date", () => {
    const source = page(
      "a",
      "Source",
      body(
        block(
          "1",
          ref("b"),
          block(
            "2",
            { type: "mega-roam-macro", text: "{{[[TODO]]}}" },
            text("Status:: In Progress"),
          ),
          block("3", { type: "mega-roam-macro", text: "{{[[DONE]]}}" }, text("Status:: Done")),
          block("4", text("{{query: [[Project]]}}")),
        ),
      ),
    );
    const titles = new Map([["b", "Project"]]);
    const rows = readOutline([source, page("b", "Project", body())]).hits;
    const ids = (q: string) => queryHits(q, rows, titles)?.map((row) => row.id);
    expect(
      ids(
        '{and: [[Project]] {not: done} TODO Status::"In Progress" by:owner edited-by:writer {between: 2026-12-12 2026-12-13}}',
      ),
    ).toEqual(["2"]);
    expect(ids("{or: [[TODO]] [[DONE]]}")).toEqual(["2", "3"]);
    expect(ids("[[Project]]")).toEqual(["1", "2", "3"]);
    expect(ids("created-by:writer")).toEqual([]);
    expect(ids("by:writer")).toEqual(["1", "2", "3"]);
    expect(ids("after:2026-12-13")).toEqual([]);
    for (const invalid of [
      "{and: [[Project]]",
      "{and:}",
      "{".repeat(10) + "TODO" + "}".repeat(10),
      "between: 2026 2027",
      "after:2026-02-29",
      "before:no",
      "between: yesterday last",
      "hello ".repeat(110),
    ])
      expect(compileQuery(invalid, titles)).toBeNull();
  });
  it("resolves relative date ranges against the journal and inherits block links and date references", () => {
    const docs = [
      page(
        "a",
        "Notes",
        body(
          block(
            "1",
            ref("b"),
            { type: "mega-block-ref", blockRef: { targetDocId: "b", targetBlockId: "abc" } },
            block("2", text("child")),
          ),
          block("3", text("{{[[query]]: ((abc))}}")),
        ),
      ),
      page("b", "February 29th, 2024", body()),
    ];
    const titles = new Map(docs.map((d) => [d.id, d.title]));
    const hits = readOutline(docs).hits;
    const match = (q: string) => queryHits(q, hits, titles, "2024-03-31")?.map((hit) => hit.id);
    expect(match("{and: ((abc)) {between: [[last month]] [[yesterday]]}}")).toEqual(["1", "2"]);
    expect(match("between: [[today]] [[next week]]")).toEqual([]);
    expect(match("between: 2024-02-29 [[March 1st, 2024]]")).toEqual(["1", "2"]);
    expect(match("after:2024-02-01")).toEqual(["1", "2"]);
  });
  it("rejects execution, nonfinite arithmetic and off-origin media", () => {
    expect(calculate("-(1 + 2) * 3 + 8/2")).toBe(-5);
    for (const expr of [
      "1/0",
      "0/0",
      "alert(5)",
      "Math.max(1,2)",
      "x=3",
      ")2(",
      "2 3",
      "()",
      "3**3",
      "9".repeat(300),
    ])
      expect(calculate(expr)).toBeNull();
    const base = "https://local.test";
    expect(localMedia("/uploads/file.mp4", base)).toBe(base + "/uploads/file.mp4");
    for (const url of [
      "javascript:void(0)",
      "data:text/html,hi",
      "https://evil.test/api/file",
      "//evil.test/file",
      "/home",
      "/api/../private",
      "/api/session",
    ])
      expect(localMedia(url, base)).toBeNull();
  });
  it("preserves external IDs and assigns independent internal IDs for every template application", () => {
    const link = (targetBlockId: string) => ({
      type: "mega-block-ref",
      version: 1,
      blockRef: { targetDocId: "src", targetBlockId },
    });
    const doc = page(
      "src",
      "Origin",
      body(
        block(
          "root",
          text("template:: Daily"),
          block("one", link("two"), link("outer"), block("two", text("child"))),
          block("three", {
            type: "mega-embed",
            targetDocId: "src",
            text: "{{[[embed]]: ((two))}}",
          }),
        ),
      ),
    );
    const [row] = outlineTemplates([doc]);
    expect(
      outlineTemplates([
        { ...doc, body: doc.body.replace("template:: Daily", "Daily #roam/templates") },
      ])[0]?.name,
    ).toBe("Daily");
    for (const value of ["#mega2/templates Daily", "Daily #mega2/templates", "Daily [[mega2/templates]]"]) {
      expect(outlineTemplates([{ ...doc, body: doc.body.replace("template:: Daily", value) }])[0]?.name).toBe("Daily");
    }
    const nodes = row!.nodes;
    const map = copyIds(nodes);
    const copy = copyOutline(nodes, "src", new Map([["src", { id: "dest", blocks: map }]]));
    expect(copy[0]!.children![0]!.blockRef).toEqual({
      targetDocId: "dest",
      targetBlockId: map.get("two"),
    });
    expect(copy[0]!.children![1]!.blockRef).toEqual({ targetDocId: "src", targetBlockId: "outer" });
    expect(copy[1]!.children![0]!.text).toBe("{{[[embed]]: ((" + map.get("two") + "))}}");
    expect(nodes[0]!.blockId).toBe("one");
    expect(copyIds(nodes).get("one")).not.toBe(map.get("one"));
    expect(() => copyIds([...nodes, ...nodes])).toThrow();
  });
  it("rejects duplicate Roam UIDs and does not expand unsupported macros or code", () => {
    expect(() =>
      importPages(
        JSON.stringify([
          {
            title: "A",
            children: [
              { uid: "one", string: "a" },
              { uid: "one", string: "b" },
            ],
          },
        ]),
      ),
    ).toThrow();
    const pages = importPages(
      JSON.stringify([
        { title: "A", children: [{ string: "{{unknown: [[A]]}}" }, { string: "\x60[[A]]\x60" }] },
      ]),
    );
    expect(pages[0]!.body).not.toContain("mega-ref");
  });
  it("restricts one-hop graphs to readable nodes even when an edge is dangling", () => {
    const graph = {
      nodes: ["a", "b", "c", "d", "orphan"].map((id) => ({
        id,
        entityId: id,
        kind: "doc" as const,
        title: id === "d" ? "2026-12-12" : id,
        href: "/" + id,
      })),
      edges: ["ab", "ba", "bc", "ax", "ad"].map((id) => ({
        id,
        kind: "wikilink" as const,
        sourceNodeId: id[0]!,
        targetNodeId: id[1]!,
      })),
    };
    const local = neighborhood(graph, "a", true, false);
    expect(local.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(local.edges.map((e) => e.id)).toEqual(["ab", "ba"]);
    expect(neighborhood(graph, "x", true, true)).toEqual({ nodes: [], edges: [] });
    expect(neighborhood(graph, null, false, true).nodes).toHaveLength(4);
    expect(neighborhood(graph, null, true, true).nodes).toHaveLength(5);
  });
});

describe("daily calendar", () => {
  it("groups real calendar dates and handles month, year and DST boundaries", () => {
    expect(isDay("2026-02-29")).toBe(false);
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2028-02-29 draft")).toBe(false);
    expect(shiftDay("2028-03-01", -1)).toBe("2028-02-29");
    expect(shiftDay("2026-11-01", 1)).toBe("2026-11-02");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    const grid = monthGrid("2026-03");
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe("2026-02-23");
    expect(grid.at(-1)).toBe("2026-04-05");
    expect(monthGrid("2021-02")).toHaveLength(28);
  });

  it("counts only open tasks and returns readable source blocks for daily references", () => {
    const day = page("day", "2028-02-29", body(
      {...block("first",text("Review")), variant:"todo"},
      {...block("other",text("Released")), variant:"todo",todoChecked:true},
      block("self",ref("day")),
    ));
    const other = page("second", "Project", body(block("source",ref("day"),ref("hidden"))));
    const result = dailyIndex([day,other,page("bad","2028-02-30",body())]);
    expect(result.days).toEqual(["2028-02-29"]);
    expect(result.tasks.get(day.title)?.map(item => item.text)).toEqual(["Review"]);
    expect(result.references.get(day.id)?.map(item => item.id)).toEqual(["source"]);
    expect(result.references.has("hidden")).toBe(false);
  });
});
