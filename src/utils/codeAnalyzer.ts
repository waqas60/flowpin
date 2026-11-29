import path from "node:path";

export const SUPPORTED_SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
]);

const IGNORED_SEGMENTS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  ".vite",
  "playwright-report",
  "test-results",
  "__pycache__",
  "__tests__",
  ".venv",
  "venv",
  "vendor",
]);

const TEST_FILE_PATTERN =
  /(?:\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs|cjs|py)|(?:^|\/)test_[^/]+\.py|(?:^|\/)[^/]+_test\.py)$/i;

export const DEFAULT_SCAN_EXCLUDE_PATHS = [
  "tests/",
  "test/",
  "__tests__/",
  "fixtures/",
  "examples/",
  "e2e/",
  "mocks/",
  "demo/",
] as const;

export const MAX_FILES_TO_SCAN = 100;
export const MAX_FILE_SIZE_BYTES = 200 * 1024;

export interface RawFlagReferenceMatch {
  flagName: string;
  lineNumber: number;
  pattern: string;
  snippet: string;
}

export interface ExtractedImportEdge {
  sourceFile: string;
  targetFile: string;
  importType: "es_import" | "commonjs_require" | "python_import";
}

function maskStringLiterals(content: string): string {
  let out = "";
  let i = 0;
  let quote: string | null = null;
  while (i < content.length) {
    const ch = content[i] ?? "";
    if (quote) {
      out += " ";
      if (ch === "\\" && i + 1 < content.length) {
        out += " ";
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      out += " ";
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function matchesExcludePaths(
  filePath: string,
  excludePaths: readonly string[]
): boolean {
  if (excludePaths.length === 0) return false;
  const normalized = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
  return excludePaths.some((rawPrefix) => {
    const prefix = rawPrefix.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!prefix) return false;
    const dirPattern = prefix.endsWith("/") ? prefix : `${prefix}/`;
    return (
      normalized === prefix ||
      normalized.startsWith(dirPattern) ||
      normalized.includes(`/${dirPattern}`)
    );
  });
}

export function isSupportedSourceFile(
  filePath: string,
  excludePaths: readonly string[] = []
): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (segments.some((segment) => IGNORED_SEGMENTS.has(segment))) {
    return false;
  }
  if (matchesExcludePaths(normalized, excludePaths)) {
    return false;
  }
  if (
    normalized.endsWith(".min.js") ||
    normalized.endsWith(".d.ts") ||
    TEST_FILE_PATTERN.test(normalized)
  ) {
    return false;
  }
  const ext = path.posix.extname(normalized).toLowerCase();
  return SUPPORTED_SOURCE_EXTENSIONS.has(ext);
}

/**
 * Removes single-line and multiline comments while preserving exact line numbers
 * and keeping string literal contents intact.
 */
export function stripCommentsPreservingLines(
  content: string,
  isPython = false
): string {
  let out = "";
  let i = 0;
  const len = content.length;

  let quote: string | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < len) {
    const ch = content[i] ?? "";
    const next = content[i + 1] ?? "";

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out += "\n";
      } else if (ch === "\r") {
        out += "\r";
      }
      i += 1;
      continue;
    }

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        out += "  ";
        i += 2;
      } else if (ch === "\n" || ch === "\r") {
        out += ch;
        i += 1;
      } else {
        out += " ";
        i += 1;
      }
      continue;
    }

    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < len) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || (!isPython && ch === "`")) {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (isPython) {
      if (ch === "#") {
        inLineComment = true;
        i += 1;
        continue;
      }
    } else {
      if (ch === "/" && next === "/") {
        inLineComment = true;
        i += 2;
        continue;
      }
      if (ch === "/" && next === "*") {
        inBlockComment = true;
        out += "  ";
        i += 2;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

interface PatternRule {
  label: string;
  regex: RegExp;
  groupIndex: number;
}

const FLAG_PATTERNS: PatternRule[] = [
  {
    label: "flagsmith.hasFeature",
    regex: /\bflagsmith\.hasFeature\(\s*(["'`])([A-Za-z0-9_.-]+)\1\s*\)/g,
    groupIndex: 2,
  },
  {
    label: "flagsmith.getValue",
    regex: /\bflagsmith\.get(?:Feature)?Value\(\s*(["'`])([A-Za-z0-9_.-]+)\1/g,
    groupIndex: 2,
  },
  {
    label: "featureFlagHelper",
    regex:
      /\b(?:hasFeature|isFeatureEnabled|getFeatureValue|checkFeature|getFlag)\(\s*(["'`])([A-Za-z0-9_.-]+)\1/g,
    groupIndex: 2,
  },
  {
    label: "pythonFlagsmith",
    regex:
      /\b(?:has_feature|is_feature_enabled|get_feature_value)\(\s*(["'])([A-Za-z0-9_.-]+)\1/g,
    groupIndex: 2,
  },
  {
    label: "flagsPropertyAccess",
    regex: /\bflags\.([A-Za-z0-9_]+)\.(?:enabled|value)\b/g,
    groupIndex: 1,
  },
];

const USE_FLAGS_REGEX = /\buseFlags\(\s*\[([^\]]+)\]\s*\)/g;
const STRING_LITERAL_REGEX = /(["'`])([A-Za-z0-9_.-]+)\1/g;

/**
 * Extracts explicit feature flag invocation references from source file lines.
 * Uses pattern-based matching after stripping comments and does not perform full AST parsing.
 */
export function extractFeatureFlagReferences(
  content: string,
  filePath = ""
): RawFlagReferenceMatch[] {
  const isPython = filePath.toLowerCase().endsWith(".py");
  const stripped = stripCommentsPreservingLines(content, isPython);
  const lines = stripped.split(/\r?\n/);
  const matches: RawFlagReferenceMatch[] = [];
  const seenPerLine = new Set<string>();

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx] ?? "";
    const executableLine = maskStringLiterals(line);
    const lineNumber = idx + 1;
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    const snippet = trimmed.slice(0, 180);

    for (const rule of FLAG_PATTERNS) {
      rule.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.regex.exec(line)) !== null) {
        const matchIndex = match.index;
        if (!executableLine.slice(matchIndex, matchIndex + match[0].length).trim()) continue;
        const flagName = match[rule.groupIndex];
        if (!flagName) continue;
        const dedupeKey = `${lineNumber}:${flagName}`;
        if (!seenPerLine.has(dedupeKey)) {
          seenPerLine.add(dedupeKey);
          matches.push({ flagName, lineNumber, pattern: rule.label, snippet });
        }
      }
    }

    USE_FLAGS_REGEX.lastIndex = 0;
    let hookMatch: RegExpExecArray | null;
    while ((hookMatch = USE_FLAGS_REGEX.exec(line)) !== null) {
      const executableLine = maskStringLiterals(line);
      if (!executableLine.slice(hookMatch.index, hookMatch.index + hookMatch[0].length).trim()) continue;
      const listRaw = hookMatch[1] ?? "";
      STRING_LITERAL_REGEX.lastIndex = 0;
      let strMatch: RegExpExecArray | null;
      while ((strMatch = STRING_LITERAL_REGEX.exec(listRaw)) !== null) {
        const flagName = strMatch[2];
        if (!flagName) continue;
        const dedupeKey = `${lineNumber}:${flagName}`;
        if (!seenPerLine.has(dedupeKey)) {
          seenPerLine.add(dedupeKey);
          matches.push({ flagName, lineNumber, pattern: "useFlags", snippet });
        }
      }
    }
  }

  return matches;
}

const JS_TS_IMPORT_REGEX =
  /(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?["'`]([^"'`]+)["'`]/g;
const DYNAMIC_IMPORT_REGEX = /\bimport\(\s*["'`]([^"'`]+)["'`]\s*\)/g;
const COMMONJS_REQUIRE_REGEX = /\brequire\(\s*["'`]([^"'`]+)["'`]\s*\)/g;
const PYTHON_RELATIVE_IMPORT_REGEX = /^\s*from\s+(\.+[A-Za-z0-9_.]*)\s+import\b/gm;

export function isBinaryContent(content: string): boolean {
  return content.includes("\u0000");
}

const DYNAMIC_FLAG_CALL_REGEX =
  /\b(?:flagsmith\.(?:hasFeature|get(?:Feature)?Value)|hasFeature|isFeatureEnabled|getFeatureValue|checkFeature|getFlag|has_feature|is_feature_enabled|get_feature_value)\(\s*([^)"'`\n][^)\n]*)\)/g;

/**
 * Detects unsupported dynamic feature-flag expressions (e.g. variables or template strings)
 * without inventing flag names.
 */
export function extractUnsupportedDynamicCalls(
  content: string,
  filePath = ""
): Array<{ lineNumber: number; expression: string }> {
  const isPython = filePath.toLowerCase().endsWith(".py");
  const stripped = stripCommentsPreservingLines(content, isPython);
  const executable = maskStringLiterals(stripped);
  const lines = stripped.split(/\r?\n/);
  const executableLines = executable.split(/\r?\n/);
  const hits: Array<{ lineNumber: number; expression: string }> = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = executableLines[idx] ?? "";
    DYNAMIC_FLAG_CALL_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = DYNAMIC_FLAG_CALL_REGEX.exec(line)) !== null) {
      const expr = (match[1] ?? "").trim();
      if (!expr) continue;
      hits.push({ lineNumber: idx + 1, expression: expr.slice(0, 120) });
    }
  }

  return hits;
}

function resolveRelativeTarget(
  sourceFile: string,
  specifier: string,
  availableFiles: Set<string>
): string | null {
  let rawResolved: string;
  if (specifier.startsWith(".")) {
    const sourceDir = path.posix.dirname(sourceFile);
    rawResolved = path.posix.normalize(path.posix.join(sourceDir, specifier));
  } else if (specifier.startsWith("@/")) {
    const subPath = specifier.slice(2);
    const aliasRoot = sourceFile.startsWith("frontend/") ? "frontend/src" : "src";
    rawResolved = path.posix.normalize(path.posix.join(aliasRoot, subPath));
  } else {
    return null;
  }

  const candidates: string[] = [rawResolved];

  const ext = path.posix.extname(rawResolved);
  if (ext === ".js" || ext === ".jsx" || ext === ".mjs" || ext === ".cjs") {
    const stem = rawResolved.slice(0, -ext.length);
    candidates.push(`${stem}.ts`, `${stem}.tsx`, `${stem}.js`, `${stem}.jsx`);
  } else if (!ext) {
    for (const candidateExt of [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py"]) {
      candidates.push(`${rawResolved}${candidateExt}`);
    }
    for (const indexFile of [
      "index.ts",
      "index.tsx",
      "index.js",
      "index.jsx",
      "__init__.py",
    ]) {
      candidates.push(path.posix.join(rawResolved, indexFile));
    }
  }

  for (const candidate of candidates) {
    if (availableFiles.has(candidate) && candidate !== sourceFile) {
      return candidate;
    }
  }

  return null;
}

function resolvePythonRelativeTarget(
  sourceFile: string,
  moduleSpec: string,
  availableFiles: Set<string>
): string | null {
  const dotsMatch = /^(\.+)(.*)$/.exec(moduleSpec);
  if (!dotsMatch) return null;

  const dotCount = dotsMatch[1]?.length ?? 1;
  const remainder = (dotsMatch[2] ?? "").replace(/\./g, "/");
  let baseDir = path.posix.dirname(sourceFile);
  for (let i = 1; i < dotCount; i += 1) {
    baseDir = path.posix.dirname(baseDir);
  }

  const targetBase = remainder
    ? path.posix.normalize(path.posix.join(baseDir, remainder))
    : baseDir;

  const candidates = [`${targetBase}.py`, path.posix.join(targetBase, "__init__.py")];
  for (const candidate of candidates) {
    if (availableFiles.has(candidate) && candidate !== sourceFile) {
      return candidate;
    }
  }
  return null;
}

/**
 * Extracts static relative module import edges resolved against scanned repository files.
 */
export function extractImportEdges(
  sourceFile: string,
  content: string,
  availableFiles: Set<string>
): ExtractedImportEdge[] {
  const isPython = sourceFile.toLowerCase().endsWith(".py");
  const stripped = stripCommentsPreservingLines(content, isPython);
  const edges: ExtractedImportEdge[] = [];
  const seen = new Set<string>();

  function addEdge(targetFile: string | null, importType: ExtractedImportEdge["importType"]) {
    if (!targetFile) return;
    const key = `${sourceFile}->${targetFile}`;
    if (!seen.has(key)) {
      seen.add(key);
      edges.push({ sourceFile, targetFile, importType });
    }
  }

  if (isPython) {
    PYTHON_RELATIVE_IMPORT_REGEX.lastIndex = 0;
    let pyMatch: RegExpExecArray | null;
    while ((pyMatch = PYTHON_RELATIVE_IMPORT_REGEX.exec(stripped)) !== null) {
      const mod = pyMatch[1];
      if (mod) {
        addEdge(
          resolvePythonRelativeTarget(sourceFile, mod, availableFiles),
          "python_import"
        );
      }
    }
    return edges;
  }

  for (const regex of [JS_TS_IMPORT_REGEX, DYNAMIC_IMPORT_REGEX]) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(stripped)) !== null) {
      const spec = match[1];
      if (spec) {
        addEdge(resolveRelativeTarget(sourceFile, spec, availableFiles), "es_import");
      }
    }
  }

  COMMONJS_REQUIRE_REGEX.lastIndex = 0;
  let reqMatch: RegExpExecArray | null;
  while ((reqMatch = COMMONJS_REQUIRE_REGEX.exec(stripped)) !== null) {
    const spec = reqMatch[1];
    if (spec) {
      addEdge(
        resolveRelativeTarget(sourceFile, spec, availableFiles),
        "commonjs_require"
      );
    }
  }

  return edges;
}
