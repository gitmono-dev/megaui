import { createHeadlessEditor } from "@lexical/headless";
import { $createTextNode, $getRoot } from "lexical";
import { $createMegaBlock, generateBlockId, NODES_CORE } from "@megaui/content";
import { $insertNestedMegaListItem } from "../commands";

const editor = createHeadlessEditor({
  namespace: "rn05-legacy-ordered-list",
  nodes: [...NODES_CORE],
  onError: (error) => {
    throw error;
  },
});

editor.update(
  () => {
    const parent = $createMegaBlock("text", generateBlockId());
    const parentText = $createTextNode("父块");
    parent.append(parentText);
    $getRoot().clear().append(parent);

    parentText.selectEnd();
    if (!$insertNestedMegaListItem("ordered")) {
      throw new Error("First $insertNestedMegaListItem('ordered') call failed");
    }

    parentText.selectEnd();
    if (!$insertNestedMegaListItem("ordered")) {
      throw new Error("Second $insertNestedMegaListItem('ordered') call failed");
    }
  },
  { discrete: true },
);

process.stdout.write(JSON.stringify(editor.getEditorState().toJSON()));
