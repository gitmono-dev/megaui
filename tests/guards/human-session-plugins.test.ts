// megaui-only (HSG-06, ADR-HSG-01 §2): TypeScript AST repository guard forbidding non-human
// Better Auth plugins across all production sources and workspace package.json manifests, plus
// asserting cookieCache.enabled === false in packages/auth/src/create-auth.ts.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const ALLOWED_CREATE_AUTH_FILE = "packages/auth/src/create-auth.ts";
const SCAN_ROOTS = ["packages", "apps"] as const;
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const EXCLUDED_DIRS = new Set(["node_modules", ".next", "dist"]);
const DEP_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

export interface BetterAuthViolation {
  file: string;
  specifier: string;
  reason: string;
}

function toPosix(filePath: string): string {
  return filePath.split("\\").join("/");
}

function scriptKindFor(filePath: string): ts.ScriptKind {
  switch (extname(filePath).toLowerCase()) {
    case ".tsx":
      return ts.ScriptKind.TSX;
    case ".jsx":
      return ts.ScriptKind.JSX;
    case ".js":
    case ".mjs":
    case ".cjs":
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TS;
  }
}

function isTestFileName(fileName: string): boolean {
  return /\.test\.[^.]+$/i.test(fileName) || /\.spec\.[^.]+$/i.test(fileName);
}

function isForbiddenPluginSubpath(specifier: string): boolean {
  return specifier.startsWith("better-auth/plugins/");
}

function isForbiddenStandalonePackage(specifier: string): boolean {
  return specifier === "@better-auth" || specifier.startsWith("@better-auth/");
}

function isAllowedCreateAuthImport(relPath: string, node: ts.ImportDeclaration): boolean {
  if (relPath !== ALLOWED_CREATE_AUTH_FILE) return false;
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.name) return false; // default import not allowed
  const bindings = clause.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return false; // namespace import not allowed
  if (bindings.elements.length === 0) return false;
  return bindings.elements.every(element => {
    const importedName = element.propertyName?.text ?? element.name.text;
    return importedName === "admin";
  });
}

function extractStringLiteral(expr: ts.Expression): string | null {
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    return expr.text;
  }
  return null;
}

function scanSourceForBetterAuthViolations(
  relPath: string,
  sourceText: string,
): BetterAuthViolation[] {
  const normalized = toPosix(relPath);
  const sf = ts.createSourceFile(
    normalized,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(normalized),
  );
  const violations: BetterAuthViolation[] = [];

  const checkSpecifier = (specifier: string, kind: string, importDecl?: ts.ImportDeclaration) => {
    if (isForbiddenPluginSubpath(specifier)) {
      violations.push({
        file: normalized,
        specifier,
        reason: `forbidden better-auth/plugins/* subpath via ${kind}`,
      });
      return;
    }
    if (isForbiddenStandalonePackage(specifier)) {
      violations.push({
        file: normalized,
        specifier,
        reason: `forbidden @better-auth/* standalone package via ${kind}`,
      });
      return;
    }
    if (specifier === "better-auth/plugins") {
      if (importDecl && isAllowedCreateAuthImport(normalized, importDecl)) {
        return;
      }
      violations.push({
        file: normalized,
        specifier,
        reason: `disallowed better-auth/plugins reference via ${kind}`,
      });
    }
  };

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      checkSpecifier(node.moduleSpecifier.text, "import", node);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      checkSpecifier(node.moduleSpecifier.text, "export-from");
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression
    ) {
      const spec = extractStringLiteral(node.moduleReference.expression);
      if (spec !== null) checkSpecifier(spec, "import-equals");
    } else if (ts.isCallExpression(node)) {
      const isRequire =
        ts.isIdentifier(node.expression) && node.expression.text === "require";
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if ((isRequire || isDynamicImport) && node.arguments.length > 0) {
        const spec = extractStringLiteral(node.arguments[0]);
        if (spec !== null) {
          checkSpecifier(spec, isRequire ? "require()" : "import()");
        }
      }
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      checkSpecifier(node.argument.literal.text, "import-type");
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return violations;
}

function scanPackageJsonForBetterAuthDeps(
  relPath: string,
  jsonText: string,
): BetterAuthViolation[] {
  const normalized = toPosix(relPath);
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  const violations: BetterAuthViolation[] = [];
  for (const section of DEP_SECTIONS) {
    const record = parsed[section];
    if (!record || typeof record !== "object" || Array.isArray(record)) continue;
    for (const depName of Object.keys(record as Record<string, unknown>)) {
      if (isForbiddenStandalonePackage(depName)) {
        violations.push({
          file: normalized,
          specifier: depName,
          reason: `forbidden @better-auth/* dependency in ${section}`,
        });
      }
    }
  }
  return violations;
}

function findCookieCacheEnabledValues(sourceText: string): Array<boolean | "non-literal"> {
  const sf = ts.createSourceFile(
    ALLOWED_CREATE_AUTH_FILE,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const values: Array<boolean | "non-literal"> = [];

  const propNameText = (name: ts.PropertyName): string | null => {
    if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
      return name.text;
    }
    return null;
  };

  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAssignment(node) &&
      propNameText(node.name) === "cookieCache" &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const prop of node.initializer.properties) {
        if (ts.isPropertyAssignment(prop) && propNameText(prop.name) === "enabled") {
          if (prop.initializer.kind === ts.SyntaxKind.FalseKeyword) {
            values.push(false);
          } else if (prop.initializer.kind === ts.SyntaxKind.TrueKeyword) {
            values.push(true);
          } else {
            values.push("non-literal");
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return values;
}

function walkProductionSourceFiles(baseDir: string): string[] {
  const out: string[] = [];
  if (!existsSync(baseDir)) return out;
  const entries = readdirSync(baseDir, { withFileTypes: true });
  for (const entry of entries) {
    if (EXCLUDED_DIRS.has(entry.name)) continue;
    const full = join(baseDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkProductionSourceFiles(full));
      continue;
    }
    if (entry.name.endsWith(".tsbuildinfo")) continue;
    if (isTestFileName(entry.name)) continue;
    if (!SOURCE_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue;
    out.push(full);
  }
  return out;
}

function walkPackageJsonFiles(baseDir: string): string[] {
  const out: string[] = [];
  if (!existsSync(baseDir)) return out;
  const entries = readdirSync(baseDir, { withFileTypes: true });
  for (const entry of entries) {
    if (EXCLUDED_DIRS.has(entry.name)) continue;
    const full = join(baseDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkPackageJsonFiles(full));
      continue;
    }
    if (entry.name === "package.json") {
      out.push(full);
    }
  }
  return out;
}

describe("HSG-06: Better Auth human-only plugin AST guard and cookieCache invariant", () => {
  it("allows only unmodified admin named import from better-auth/plugins in create-auth.ts across all production sources", () => {
    const files = SCAN_ROOTS.flatMap(dir => walkProductionSourceFiles(join(ROOT, dir)));
    expect(files.length).toBeGreaterThan(0);

    const violations: BetterAuthViolation[] = [];
    for (const absPath of files) {
      const relPath = toPosix(relative(ROOT, absPath));
      const content = readFileSync(absPath, "utf8");
      violations.push(...scanSourceForBetterAuthViolations(relPath, content));
    }

    expect(violations).toEqual([]);
  });

  it("forbids any @better-auth/* dependency across all 13 workspace package.json manifests", () => {
    const manifests = [
      join(ROOT, "package.json"),
      ...SCAN_ROOTS.flatMap(dir => walkPackageJsonFiles(join(ROOT, dir))),
    ];
    expect(manifests).toHaveLength(13);

    const violations: BetterAuthViolation[] = [];
    for (const absPath of manifests) {
      const relPath = toPosix(relative(ROOT, absPath));
      const content = readFileSync(absPath, "utf8");
      violations.push(...scanPackageJsonForBetterAuthDeps(relPath, content));
    }

    expect(violations).toEqual([]);
  });

  it("keeps session.cookieCache.enabled === false in packages/auth/src/create-auth.ts", () => {
    const content = readFileSync(join(ROOT, ALLOWED_CREATE_AUTH_FILE), "utf8");
    expect(findCookieCacheEnabledValues(content)).toEqual([false]);
  });

  describe("ADR-HSG-01 §2 self-tests (1 positive + 11 negative fixtures)", () => {
    it("positive: allows exact `import { admin } from \"better-auth/plugins\";` in create-auth.ts", () => {
      const violations = scanSourceForBetterAuthViolations(
        ALLOWED_CREATE_AUTH_FILE,
        'import { admin } from "better-auth/plugins";\n',
      );
      expect(violations).toEqual([]);
    });

    it("rejects even `import { admin } from \"better-auth/plugins\";` outside create-auth.ts", () => {
      const violations = scanSourceForBetterAuthViolations(
        "apps/web/lib/other.ts",
        'import { admin } from "better-auth/plugins";\n',
      );
      expect(violations.length).toBeGreaterThan(0);
    });

    const negativeSourceFixtures: ReadonlyArray<readonly [string, string, string]> = [
      [
        "negative 1 (comment interference)",
        ALLOWED_CREATE_AUTH_FILE,
        'import { bearer } /* c */ from "better-auth/plugins";\n',
      ],
      [
        "negative 2 (alias disguise)",
        ALLOWED_CREATE_AUTH_FILE,
        'import { bearer as admin } from "better-auth/plugins";\n',
      ],
      [
        "negative 3 (namespace import)",
        ALLOWED_CREATE_AUTH_FILE,
        'import * as plugins from "better-auth/plugins";\n',
      ],
      [
        "negative 4 (default import)",
        ALLOWED_CREATE_AUTH_FILE,
        'import plugins from "better-auth/plugins";\n',
      ],
      [
        "negative 5 (multiline import)",
        ALLOWED_CREATE_AUTH_FILE,
        'import {\n  admin,\n  bearer\n} from "better-auth/plugins";\n',
      ],
      [
        "negative 6 (re-export)",
        ALLOWED_CREATE_AUTH_FILE,
        'export { mcp } from "better-auth/plugins";\n',
      ],
      [
        "negative 7 (CommonJS require)",
        "apps/web/lib/some-route.cjs",
        'const p = require("better-auth/plugins");\n',
      ],
      [
        "negative 8 (dynamic import())",
        "apps/web/lib/some-route.mts",
        'export async function load() { return await import("better-auth/plugins"); }\n',
      ],
      [
        "negative 9 (forbidden subpath)",
        ALLOWED_CREATE_AUTH_FILE,
        'import { bearer } from "better-auth/plugins/bearer";\n',
      ],
      [
        "negative 11 (standalone @better-auth/* source import)",
        "packages/auth/src/extra.ts",
        'import { apiKey } from "@better-auth/api-key";\n',
      ],
    ];

    it.each(negativeSourceFixtures)("%s is rejected", (_label, file, code) => {
      const violations = scanSourceForBetterAuthViolations(file, code);
      expect(violations.length).toBeGreaterThan(0);
    });

    it("negative 10 (workspace package.json @better-auth/* dependency) is rejected", () => {
      const violations = scanPackageJsonForBetterAuthDeps(
        "packages/auth/package.json",
        JSON.stringify({
          name: "@megaui/auth",
          dependencies: {
            "@better-auth/api-key": "^1.0.0",
          },
        }),
      );
      expect(violations).toHaveLength(1);
      expect(violations[0]?.specifier).toBe("@better-auth/api-key");
    });

    it("cookieCache self-test detects enabled: true regression", () => {
      const values = findCookieCacheEnabledValues(
        "export const cfg = { session: { cookieCache: { enabled: true } } };",
      );
      expect(values).toEqual([true]);
    });
  });
});
