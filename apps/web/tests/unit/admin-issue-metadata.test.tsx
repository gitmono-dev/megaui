// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IssueMetadataCatalog } from "@megaui/core";

const apiMocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
}));

vi.mock("@megaui/ui/query", async (original) => ({
  ...await original<typeof import("@megaui/ui/query")>(),
  megaGet: apiMocks.get,
  megaPost: apiMocks.post,
  megaPatch: apiMocks.patch,
  megaDelete: apiMocks.del,
}));

import { IssueMetadataPanel } from "@/app/[lang]/workspace/admin/issues/issue-metadata-panel";

const sampleCatalog: IssueMetadataCatalog = {
  labels: [
    { id: "ilbl_1", name: "bug", color: "#cf222e", description: "Something is broken", sortOrder: 1 },
  ],
  types: [
    { id: "ityp_1", key: "task", name: "Task", color: "#106ba3", description: "Work item", sortOrder: 1 },
  ],
  priorities: [
    { id: "ipri_1", key: "P1", name: "High", color: "#9a6700", description: "High priority", rank: 1, isDefault: false },
  ],
  projects: [
    { id: "iprj_1", name: "Core Engine", color: "#1a7f37", description: "Core", status: "active", sortOrder: 1 },
  ],
  milestones: [
    { id: "imil_1", title: "v0.45.7", description: "Release", dueDate: "2026-12-31", state: "open", openIssueCount: 2, closedIssueCount: 1, progress: 33 },
  ],
};

afterEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
});

describe("IssueMetadataPanel", () => {
  it("renders all 5 metadata tabs and creates/deletes items via issue-metadata BFF endpoints", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    apiMocks.get.mockResolvedValue(sampleCatalog);
    apiMocks.post.mockResolvedValue({
      id: "ilbl_2",
      name: "docs",
      color: "#106ba3",
      description: "Docs",
      sortOrder: 0,
    });
    apiMocks.del.mockResolvedValue({ deleted: true, id: "ilbl_1" });

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <IssueMetadataPanel locale="en" />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain("Something is broken");
    });

    const tabs = container.querySelectorAll('[role="tab"]');
    expect(tabs).toHaveLength(5);

    const nameInput = container.querySelector<HTMLInputElement>('[data-mega-admin-issues="create-name"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(nameInput, "docs");
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector<HTMLFormElement>('[data-mega-admin-issues="create-form"]')!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => {
      expect(apiMocks.post).toHaveBeenCalledWith(
        ["system-admin", "issue-metadata", "labels"],
        expect.objectContaining({ name: "docs" }),
      );
    });

    const deleteBtn = container.querySelector<HTMLButtonElement>('[data-mega-admin-issues="delete"]')!;
    await act(async () => {
      deleteBtn.click();
    });
    await vi.waitFor(() => {
      expect(apiMocks.del).toHaveBeenCalledWith(["system-admin", "issue-metadata", "labels", "ilbl_1"]);
    });

    // Switch through remaining 4 tabs and verify data renders.
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-mega-admin-issues-tab="types"]')!.click();
    });
    expect(container.textContent).toContain("Task");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-mega-admin-issues-tab="priorities"]')!.click();
    });
    expect(container.textContent).toContain("P1");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-mega-admin-issues-tab="projects"]')!.click();
    });
    expect(container.textContent).toContain("Core Engine");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-mega-admin-issues-tab="milestones"]')!.click();
    });
    expect(container.textContent).toContain("v0.45.7");
    expect(container.textContent).toContain("33%");

    await act(async () => root.unmount());
    client.clear();
  });
});
