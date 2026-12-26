export const extensions = {
  diagrams: ["mermaid", "diagram", "timeline"],
  boards: ["whiteboard", "excalidraw"],
  timers: ["timer", "pomo"],
  reviewCards: ["card"],
};
export type Extension = keyof typeof extensions;
export function schedule(previous: number, remembered: boolean, now = new Date()) {
  const interval = remembered ? Math.min(365, Math.max(1, previous * 2)) : 0;
  const due = new Date(now);
  if (interval) due.setDate(due.getDate() + interval);
  else due.setMinutes(due.getMinutes() + 10);
  return { interval, due: due.toISOString() };
}
