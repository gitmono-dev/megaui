// @vitest-environment happy-dom
import { createRef, useState } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownEditor, type MarkdownEditorHandle } from "./markdown-editor";

describe("MarkdownEditor", () => {
  it("round-trips Markdown source and accepts controlled resets", async () => {
    const handle = createRef<MarkdownEditorHandle>();
    function Harness() {
      const [value, setValue] = useState("```ts\n  const x = 1\n```\n");
      return <><MarkdownEditor editorRef={handle} value={value} onChange={setValue} placeholder="Write" />
        <output data-testid="value">{value}</output><button onClick={() => setValue("")}>Reset</button></>;
    }
    render(<Harness />);
    expect(screen.getByRole("textbox").textContent).toContain("const x = 1");
    await act(async () => handle.current?.wrapSelection("**", "**"));
    await waitFor(() => expect(screen.getByTestId("value").textContent).toBe("```ts\n  const x = 1\n```\n****"));
    await act(async () => screen.getByRole("button", { name: "Reset" }).click());
    await waitFor(() => expect(screen.getByRole("textbox").textContent).toBe(""));
  });
});
