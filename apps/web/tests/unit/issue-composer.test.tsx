// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getTranslation } from "@megaui/i18n";

const mocks = vi.hoisted(() => ({ post: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));
vi.mock("@/hooks/use-translation", async () => {
  const { getTranslation } = await import("@megaui/i18n");
  return { useTranslation: () => ({ t: getTranslation("zh-CN"), locale: "zh-CN" }) };
});
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "self", name: "Ada" } } }) },
}));
vi.mock("@megaui/ui/query", async (original) => ({
  ...await original<typeof import("@megaui/ui/query")>(),
  megaGet: vi.fn().mockResolvedValue({ members: [], labels: [], projects: [], milestones: [] }),
  megaPost: mocks.post,
}));
import { IssueComposer } from "@/app/[lang]/workspace/issues/new/issue-composer";
import styles from "@/app/[lang]/workspace/issues/new/issue-composer.module.css";

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("issue composer (GitHub style + headless Roam editor)", () => {
  it("renders GitHub Create new issue layout with headless editor, bottom attach strip inside border, and 6 gear-icon sidebar sections", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const node = document.createElement("div");
    document.body.append(node);
    const root = createRoot(node);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <IssueComposer listQuery="" />
        </QueryClientProvider>,
      );
    });

    expect(node.querySelector("h1")?.textContent).toBe("创建新议题");
    expect(node.querySelector('[data-mega-issues="new-title"]')).not.toBeNull();
    expect(node.querySelector('[data-mega-issues="new-body"]')).not.toBeNull();
    // Headless Roam composer: no Write/Preview buttons or formatting toolbar inside editor frame.
    expect(node.querySelector('button[aria-label="粗体"]')).toBeNull();
    // 6 sidebar property triggers: Assignees, Labels, Type, Fields(Priority), Projects, Milestone.
    expect(node.querySelectorAll('button[data-mega-control="issue-property"]')).toHaveLength(6);

    const page = node.querySelector<HTMLElement>('main[data-mega-issues="create"]')!;
    const form = page.querySelector<HTMLFormElement>("form")!;
    const mainColumn = form.querySelector<HTMLElement>(`.${styles.mainColumn}`)!;
    const titleGroup = node.querySelector('[data-mega-issues="new-title"]')!.closest(`.${styles.fieldGroup}`)!;
    const descriptionGroup = node.querySelector('[data-mega-issues="new-body"]')!.closest(`.${styles.fieldGroup}`)!;
    const pageClass = styles.page ?? "";
    const formClass = styles.form ?? "";
    const descriptionGroupClass = styles.descriptionGroup ?? "";
    expect(pageClass).not.toBe("");
    expect(formClass).not.toBe("");
    expect(descriptionGroupClass).not.toBe("");
    expect(page.classList.contains(pageClass)).toBe(true);
    expect(form.classList.contains(formClass)).toBe(true);
    expect(mainColumn).not.toBeNull();
    expect(titleGroup.classList.contains(descriptionGroupClass)).toBe(false);
    expect(descriptionGroup.classList.contains(descriptionGroupClass)).toBe(true);
    expect(descriptionGroup.querySelector(`.${styles.editor} > .${styles.editorSurface} [data-mega-issues="new-body"]`)).not.toBeNull();
    expect(form.querySelector(`aside.${styles.sidebar}`)).not.toBeNull();

    await act(async () => root.unmount());
    client.clear();
  });

  it("uploads an attached image via /api/upload and inserts it into the headless Roam description", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { url: "https://example.test/picture.png" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetcher);
    const node = document.createElement("div");
    document.body.append(node);
    const root = createRoot(node);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <IssueComposer listQuery="" />
        </QueryClientProvider>,
      );
    });
    const file = new File(["bytes"], "picture.png", { type: "image/png" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const input = node.querySelector<HTMLInputElement>('input[type="file"]')!;
    input.files = transfer.files;
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(fetcher).toHaveBeenCalledWith(
      "/api/upload?purpose=attachment",
      expect.objectContaining({ method: "POST" }),
    );
    const bodyEl = node.querySelector('[data-mega-issues="new-body"]')!;
    await vi.waitFor(() => {
      const img = bodyEl.querySelector('[data-mega-content="image"] img');
      expect(img?.getAttribute("src")).toContain("https://example.test/picture.png");
      expect(img?.getAttribute("alt")).toBe("picture.png");
    });
    await act(async () => root.unmount());
    client.clear();
  });

  it("keeps creating after a successful save and resets the draft", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.post.mockResolvedValue({ number: 123 });
    const node = document.createElement("div");
    document.body.append(node);
    const root = createRoot(node);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <IssueComposer listQuery="" />
        </QueryClientProvider>,
      );
    });
    const title = node.querySelector<HTMLInputElement>("#issue-title")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(title, "First");
      title.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const checkbox = node.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => {
      checkbox.click();
    });
    await act(async () => {
      node.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(mocks.post).toHaveBeenCalledWith("issues", expect.objectContaining({ title: "First" }));
    expect(title.value).toBe("");
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(node.querySelector<HTMLButtonElement>('[data-mega-issues="new-submit"]')!.disabled).toBe(true);
    expect(node.textContent).toContain(getTranslation("zh-CN").workspace.issues.create.createMore);
    await act(async () => root.unmount());
    client.clear();
  });
});
