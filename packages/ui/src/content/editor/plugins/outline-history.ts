import { $addUpdateTag, $onUpdate, HISTORY_PUSH_TAG, type LexicalEditor } from "lexical";

// Lexical's CollaborationPlugin publishes its active Yjs UndoManager on the editor.
const collabUndo = Symbol.for("@lexical/yjs/UndoManager");
type CollaborativeEditor = LexicalEditor & { [collabUndo]?: { stopCapturing(): void } };

export function $isolateOutlineEdit(editor: LexicalEditor) {
  $addUpdateTag(HISTORY_PUSH_TAG);
  const history = (editor as CollaborativeEditor)[collabUndo];
  if (!history) return;
  history.stopCapturing();
  $onUpdate(() => history.stopCapturing());
}

