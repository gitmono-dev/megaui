import { createElement, type ReactNode } from "react";

// MathML leaves unsupported TeX visible as plain text. Never parse markup or run commands.
export function formula(source: string): ReactNode {
  if (source.length > 512) return null;
  const tokens = source.match(/\\[a-zA-Z]+|\d+\.?\d*|[^\s]/gu) ?? [];
  const symbols: Record<string, string> = {
    "\\pm": "±",
    "\\times": "×",
    "\\cdot": "·",
    "\\pi": "π",
    "\\alpha": "α",
    "\\beta": "β",
    "\\gamma": "γ",
    "\\sum": "∑",
    "\\infty": "∞",
    "\\le": "≤",
    "\\ge": "≥",
    "\\neq": "≠",
  };
  let index = 0;
  const node = (tag: string, ...children: ReactNode[]) =>
    createElement(tag, { key: index }, ...children);
  function atom(depth: number): ReactNode {
    const token = tokens[index++];
    if (!token || depth > 12 || /^[}_^]$/.test(token)) throw new Error();
    if (token === "{") {
      const result = row(depth + 1);
      if (tokens[index++] !== "}") throw new Error();
      return result;
    }
    if (token === "\\sqrt") return node("msqrt", atom(depth + 1));
    if (token === "\\frac") return node("mfrac", atom(depth + 1), atom(depth + 1));
    if (token.startsWith("\\") && !symbols[token]) throw new Error();
    return node(
      /^\d/.test(token) ? "mn" : /^[a-z]$/i.test(token) ? "mi" : "mo",
      symbols[token] ?? token,
    );
  }
  function row(depth: number): ReactNode {
    const nodes: ReactNode[] = [];
    while (index < tokens.length && tokens[index] !== "}") {
      let base = atom(depth);
      let low: ReactNode, high: ReactNode;
      while (tokens[index] === "^" || tokens[index] === "_") {
        if (tokens[index++] === "^") {
          if (high) throw new Error();
          high = atom(depth);
        } else {
          if (low) throw new Error();
          low = atom(depth);
        }
      }
      if (low && high) base = node("msubsup", base, low, high);
      else if (low) base = node("msub", base, low);
      else if (high) base = node("msup", base, high);
      nodes.push(base);
    }
    if (!nodes.length) throw new Error();
    return node("mrow", ...nodes);
  }
  try {
    const result = row(0);
    return index === tokens.length ? createElement("math", { "aria-label": source }, result) : null;
  } catch {
    return null;
  }
}
