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
  ".venv",
  "venv",
  "vendor",
]);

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

export function isSupportedSourceFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (segments.some((segment) => IGNORED_SEGMENTS.has(segment))) {
    return false;
  }
  if (normalized.endsWith(".min.js") || normalized.endsWith(".d.ts")) {
    return false;
  }
  const ext = path.posix.extname(normalized).toLowerCase();
  return SUPPORTED_SOURCE_EXTENSIONS.has(ext);
}

interface PatternRule {
  label: string;
  regex: RegExp;
  groupIndex: number;
}

const FLAG_PATTERNS: PatternRule[] = [
  {
    label: "flagsmith.hasFeature",
    regex: /\bflagsmith\.hasFeature\(\s*["'`]([A-Za-z0-9_.-]+)["'`]\s*\)/g,
    groupIndex: 1,
  },
  {
    label: "flagsmith.getValue",
    regex: /\bflagsmith\.get(?:Feature)?Value\(\s*["'`]([A-Za-z0-9_.-]+)["'`]/g,
    groupIndex: 1,
  },
  {
    label: "featureFlagHelper",
    regex:
      /\b(?:hasFeature|isFeatureEnabled|getFeatureValue|checkFeature|getFlag)\(\s*["'`]([A-Za-z0-9_.-]+)["'`]/g,
    groupIndex: 1,
  },
  {
    label: "pythonFlagsmith",
    regex:
      /\b(?:has_feature|is_feature_enabled|get_feature_value)\(\s*["']([A-Za-z0-9_.-]+)["']/g,
    groupIndex: 1,
  },
  {
    label: "flagsPropertyAccess",
    regex: /\bflags\.([A-Za-z0-9_]+)\.(?:enabled|value)\b/g,
    groupIndex: 1,
  },
];

const USE_FLAGS_REGEX = /\buseFlags\(\s*\[([^\]]+)\]\s*\)/g;
const STRING_LITERAL_REGEX = /["'`]([A-Za-z0-9_.-]+)["'`]/g;

/**
 * Extracts explicit feature flag invocation references from source file lines.
 * Uses pattern-based matching and does not perform full AST parsing.
 */
export function extractFeatureFlagReferences(content: string): RawFlagReferenceMatch[] {
  const lines = content.split(/\r?\n/);
  const matches: RawFlagReferenceMatch[] = [];
  const seenPerLine = new Set<string>();

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx] ?? "";
    const lineNumber = idx + 1;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("#")) {
      continue;
    }

    const snippet = trimmed.slice(0, 180);

    for (const rule of FLAG_PATTERNS) {
      rule.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.regex.exec(line)) !== null) {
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
      const listRaw = hookMatch[1] ?? "";
      STRING_LITERAL_REGEX.lastIndex = 0;
      let strMatch: RegExpExecArray | null;
      while ((strMatch = STRING_LITERAL_REGEX.exec(listRaw)) !== null) {
        const flagName = strMatch[1];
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

function resolveRelativeTarget(
  sourceFile: string,
  specifier: string,
  availableFiles: Set<string>
): string | null {
  if (!specifier.startsWith(".")) {
    return null;
  }

  const sourceDir = path.posix.dirname(sourceFile);
  const rawResolved = path.posix.normalize(path.posix.join(sourceDir, specifier));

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

  if (sourceFile.endsWith(".py")) {
    PYTHON_RELATIVE_IMPORT_REGEX.lastIndex = 0;
    let pyMatch: RegExpExecArray | null;
    while ((pyMatch = PYTHON_RELATIVE_IMPORT_REGEX.exec(content)) !== null) {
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
    while ((match = regex.exec(content)) !== null) {
      const spec = match[1];
      if (spec) {
        addEdge(resolveRelativeTarget(sourceFile, spec, availableFiles), "es_import");
      }
    }
  }

  COMMONJS_REQUIRE_REGEX.lastIndex = 0;
  let reqMatch: RegExpExecArray | null;
  while ((reqMatch = COMMONJS_REQUIRE_REGEX.exec(content)) !== null) {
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
