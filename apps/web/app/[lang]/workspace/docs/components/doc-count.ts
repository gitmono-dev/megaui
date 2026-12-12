export type DocCountLabel = { one: string; other: string };

export function docCountLabel(label: DocCountLabel, count: number): string {
  return (count === 1 ? label.one : label.other).replace("{count}", String(count));
}
