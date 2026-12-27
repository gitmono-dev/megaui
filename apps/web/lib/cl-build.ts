// Shared by the checks page and its trigger route. A revision can move back
// to an earlier commit, so a commit ID alone cannot pin the displayed change.
export function clBuildTag(revision: number, commit: string): string {
  return `"cl-${revision}-${commit}"`;
}

export type ScorpioWorkerState = "connected" | "offline" | "unknown";
