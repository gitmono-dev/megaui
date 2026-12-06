import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { getTranslation } from "@megaui/i18n";
import { DocDeleteDialog } from "@/app/[lang]/workspace/docs/components/doc-delete-dialog";
import { DocToolbar } from "@/app/[lang]/workspace/docs/components/doc-toolbar";

describe("DocDeleteDialog", () => {
  it("explains reference unlinking with count when the doc has backlinks", () => {
    const en = getTranslation("en").workspace.docDetail.toolbar.deleteDialog;
    const html = renderToStaticMarkup(
      <DocDeleteDialog
        deleting={false}
        docTitle="Architecture Spec"
        labels={en}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
        referenceCount={3}
      />,
    );
    expect(html).toContain("Delete document?");
    expect(html).toContain("Architecture Spec");
    expect(html).toContain("referenced 3 time(s)");
    expect(html).toContain("unlink those references while keeping their text");
  });

  it("renders zh-CN copy when no backlinks are detected", () => {
    const zh = getTranslation("zh-CN").workspace.docDetail.toolbar.deleteDialog;
    const html = renderToStaticMarkup(
      <DocDeleteDialog
        deleting={false}
        docTitle="测试文档"
        labels={zh}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
        referenceCount={0}
      />,
    );
    expect(html).toContain("删除文档？");
    expect(html).toContain("测试文档");
    expect(html).toContain("取消引用并保留原有文字");
  });
});

describe("DocToolbar delete entry", () => {
  it("shows delete button only when onDelete is provided", () => {
    const detail = getTranslation("en").workspace.docDetail;
    const labels = {
      breadcrumbDocs: detail.toolbar.breadcrumbDocs,
      deferredTooltip: detail.toolbar.deferredTooltip,
      delete: detail.toolbar.delete,
      edit: detail.toolbar.edit,
      exportDoc: detail.toolbar.exportDoc,
      history: detail.toolbar.history,
      rename: detail.toolbar.rename,
      renameAriaLabel: detail.toolbar.renameAriaLabel,
      renameCancel: detail.toolbar.renameCancel,
      renameSave: detail.toolbar.renameSave,
      share: detail.toolbar.share,
      starAriaLabel: detail.metaEditor.starAriaLabel,
      unstarAriaLabel: detail.metaEditor.unstarAriaLabel,
    };

    const withDelete = renderToStaticMarkup(
      <DocToolbar
        docsHref="/en/workspace/docs"
        editHref="/en/workspace/docs/doc_1"
        isStarred={false}
        labels={labels}
        onDelete={vi.fn()}
        onShare={vi.fn()}
        onStar={vi.fn()}
        showEditEntry={false}
        starring={false}
        title="Owned Doc"
      />,
    );
    expect(withDelete).toContain('data-mega-docs="delete-entry"');
    expect(withDelete).toContain("Delete");

    const withoutDelete = renderToStaticMarkup(
      <DocToolbar
        docsHref="/en/workspace/docs"
        editHref="/en/workspace/docs/doc_1"
        isStarred={false}
        labels={labels}
        onShare={vi.fn()}
        onStar={vi.fn()}
        showEditEntry={false}
        starring={false}
        title="Shared Doc"
      />,
    );
    expect(withoutDelete).not.toContain('data-mega-docs="delete-entry"');
  });
});
