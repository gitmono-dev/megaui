export const codeLanguages = [
  "JavaScript", "Clojure", "CSS", "Elixir", "HTML", "Go", "Rust", "TypeScript", "Python",
  "Java", "C", "C++", "C#", "JSON", "Bash", "SQL", "Ruby", "PHP", "Kotlin", "Swift",
  "Markdown", "YAML", "TOML", "XML", "Lua", "JSX", "TSX", "Scala", "Dart", "R",
].map((name) => ({
  name,
  id: name === "C++" ? "cpp" : name === "C#" ? "csharp" : name.toLowerCase(),
}));

// Only suggest a grammar for strong signatures. An explicit language always wins.
export function detectCodeLanguage(source: string): string {
  if (/^\s*(?:pub\s+)?(?:async\s+)?fn\s+\w+\s*\(/m.test(source)) return "rust";
  if (/^\s*(?:package\s+\w+|func\s+(?:\([^)]*\)\s*)?\w+\s*\()/m.test(source)) return "go";
  if (/^\s*(?:async\s+)?def\s+\w+\(.*\).*:\s*$/m.test(source)) return "python";
  if (/^\s*(?:export\s+)?(?:const|let|var|function)\s+\w+/m.test(source)) return "javascript";
  return "";
}
