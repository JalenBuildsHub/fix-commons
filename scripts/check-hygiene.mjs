#!/usr/bin/env node
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { recipes } from "../recipes.mjs";

const PUBLIC_ORIGIN = "https://fixes.nymrel.com";
const PUBLIC_CONTACT_EMAIL = ["contact", "nymrel.com"].join("@");
const PUBLIC_CONTACT_FILES = new Set([
  "PRIVACY.md",
  "SECURITY.md",
  "README.md",
  "dist/privacy/index.html"
]);

const SKIPPED_DIRS = new Set([".git", "node_modules", "dist", "coverage", "release-private"]);
const TEXT_EXTENSIONS = new Set([
  ".mjs", ".js", ".cjs", ".json", ".md", ".txt", ".html", ".css", ".svg",
  ".yml", ".yaml", ".xml", ".sh", ".ps1", ".cmd", ".bat", ".toml", ".ini", ".cfg"
]);
const TEXT_BASENAMES = new Set(["LICENSE", ".gitignore", ".nojekyll", "_headers"]);

const FORBIDDEN_FILE_PATTERNS = [
  { ruleId: "forbidden-file", re: /(?:^|\/)\.env(?:\.(?!example$|sample$|template$).+)?$/i, message: "Environment file must not be committed to a public repository." },
  { ruleId: "forbidden-file", re: /\.(?:pem|key|p12|pfx|jks|keystore)$/i, message: "Key or certificate material must not be committed to a public repository." },
  { ruleId: "forbidden-file", re: /(?:^|\/)(?:id_rsa|id_dsa|id_ecdsa|id_ed25519)(?:\.pub)?$/i, message: "SSH key file must not be committed to a public repository." },
  { ruleId: "forbidden-file", re: /(?:^|\/)\.npmrc$/i, message: "Registry auth configuration must not be committed to a public repository." },
  { ruleId: "forbidden-file", re: /(?:^|\/)release-private(?:\/|$)/i, message: "Private release artifacts must not be tracked in a public repository." },
  { ruleId: "forbidden-file", re: /(?:^|\/)(?:\.DS_Store|Thumbs\.db)$/i, message: "OS metadata file must not be committed." }
];

const PEM_KEY_RE = new RegExp("-----" + "BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----");
const SYNTHETIC_AUTH_MARKER = ["Authorization:", "Bearer", "ultra-secret-value"].join(" ");
const SYNTHETIC_CRED_URL_MARKER = ["https://", "username", ":", "secret", "@"].join("");
const SYNTHETIC_WIN_USER_RE = new RegExp("^C:\\\\+Users\\\\+RealPerson(?:\\\\|$)", "i");
const SYNTHETIC_UNIX_USER_RE = /^\/home\/real-person(?:\/|$)/;
const RFC2606_EMAIL_RE = /@(?:example\.(?:com|org|net))$/i;

const CONTENT_RULES = [
  {
    ruleId: "local-user-path",
    re: /[A-Za-z]:\\+Users\\+[^\\\s"'`<>|]+|[A-Za-z]:\/Users\/[^/\s"'`<>|]+/gi,
    message: "Machine-local Windows user path detected."
  },
  {
    ruleId: "local-user-path",
    re: /(?:^|[\s"'`(=\[])(\/(?:Users|home)\/[A-Za-z0-9._-]+)/g,
    matchGroup: 1,
    message: "Machine-local Unix user home path detected."
  },
  {
    ruleId: "local-user-path",
    re: /(?:^|[\s"'`(=])(\\\\[A-Za-z0-9._-]+\\[A-Za-z0-9$._-]+)/g,
    matchGroup: 1,
    message: "Local UNC network share path detected."
  },
  {
    ruleId: "secret-material",
    re: PEM_KEY_RE,
    message: "Private key block header detected."
  },
  {
    ruleId: "secret-material",
    re: /\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,})\b/g,
    message: "GitHub token pattern detected."
  },
  {
    ruleId: "secret-material",
    re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    message: "AWS access key identifier pattern detected."
  },
  {
    ruleId: "secret-material",
    re: /\b(?:sk-(?:proj-|ant-api\d+-|live-|test-)?[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[0-9A-Za-z-]{10,}|(?:npm|pypi)-[A-Za-z0-9_-]{20,})\b/g,
    message: "Vendor API token pattern detected."
  },
  {
    ruleId: "secret-material",
    re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    message: "JWT bearer token pattern detected."
  },
  {
    ruleId: "secret-material",
    re: /\b(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?):\/\/[^/\s@"'`]+:[^/\s@"'`]+@/gi,
    message: "URL or connection string with embedded credentials detected."
  },
  {
    ruleId: "secret-material",
    re: /\b(?:authorization|proxy-authorization)\s*:\s*(?:bearer|basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
    message: "Hardcoded authorization header credential detected."
  },
  {
    ruleId: "private-infra-host",
    re: /(?<![.\w-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:workers\.dev|pages\.dev|supabase\.co|vercel\.app|netlify\.app|neon\.tech|upstash\.io|r2\.dev|internal|local|lan|corp|home\.arpa)\b/gi,
    message: "Private, staging, or managed-backend infrastructure hostname detected."
  },
  {
    ruleId: "private-infra-host",
    re: /\b(?:10\.(?:\d{1,3}\.){2}\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})\b/g,
    message: "Private or CGNAT IPv4 address detected."
  },
  {
    ruleId: "unapproved-email",
    re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    message: "Unapproved email address detected in public repository content."
  }
];

function normalizePath(value) {
  return String(value || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

function isTextPath(relativePath) {
  const name = basename(relativePath);
  if (TEXT_BASENAMES.has(name)) return true;
  return TEXT_EXTENSIONS.has(extname(name).toLowerCase());
}

function isAllowedDiagnoseFixture(relativePath, ruleId, matchedValue, lineText) {
  if (relativePath !== "tests/diagnose.test.mjs") return false;
  if (ruleId === "local-user-path") {
    return SYNTHETIC_WIN_USER_RE.test(matchedValue) || SYNTHETIC_UNIX_USER_RE.test(matchedValue);
  }
  if (ruleId === "secret-material") {
    if (matchedValue === SYNTHETIC_AUTH_MARKER) return true;
    if (matchedValue.toLowerCase() === SYNTHETIC_CRED_URL_MARKER && lineText.includes("example.com")) return true;
    if (PEM_KEY_RE.test(matchedValue) && (lineText.includes("very-secret") || lineText.includes("unfinished-secret"))) {
      return true;
    }
  }
  return false;
}

export function checkFilename(relativePath) {
  const normalized = normalizePath(relativePath);
  const findings = [];
  for (const rule of FORBIDDEN_FILE_PATTERNS) {
    if (rule.re.test(normalized)) {
      findings.push({ file: normalized, line: 0, ruleId: rule.ruleId, message: rule.message });
    }
  }
  return findings;
}

export function scanText(content, relativePath, options = {}) {
  const normalized = normalizePath(relativePath);
  const strict = Boolean(options.strict);
  const findings = [];
  const lines = String(content ?? "").replace(/\r\n?/g, "\n").split("\n");

  for (let index = 0; index < lines.length; index++) {
    const lineText = lines[index];
    const lineNumber = index + 1;
    for (const rule of CONTENT_RULES) {
      const regex = new RegExp(rule.re.source, rule.re.flags.includes("g") ? rule.re.flags : rule.re.flags + "g");
      let match;
      while ((match = regex.exec(lineText)) !== null) {
        const value = rule.matchGroup ? match[rule.matchGroup] : match[0];
        if (!value) continue;

        if (rule.ruleId === "unapproved-email") {
          const lower = value.toLowerCase();
          if (lower === PUBLIC_CONTACT_EMAIL && PUBLIC_CONTACT_FILES.has(normalized)) continue;
          if (!strict && normalized.startsWith("tests/") && RFC2606_EMAIL_RE.test(lower)) continue;
        }

        if (!strict && isAllowedDiagnoseFixture(normalized, rule.ruleId, value, lineText)) {
          continue;
        }

        // Never echo matched sensitive values into findings.
        findings.push({
          file: normalized,
          line: lineNumber,
          ruleId: rule.ruleId,
          message: rule.message
        });
        break;
      }
    }
  }

  return findings;
}

function stripYamlComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

export function checkWorkflowSecurity(content, relativePath) {
  const normalized = normalizePath(relativePath);
  const findings = [];
  const rawLines = String(content ?? "").replace(/\r\n?/g, "\n").split("\n");
  const lines = rawLines.map(stripYamlComment);

  let hasTopLevelPermissions = false;
  let inJobs = false;
  let currentJob = null;
  let currentJobLine = 0;
  let currentJobHasTimeout = false;

  const finalizeJob = () => {
    if (currentJob && !currentJobHasTimeout) {
      findings.push({
        file: normalized,
        line: currentJobLine,
        ruleId: "workflow-missing-timeout",
        message: `Workflow job "${currentJob}" must declare timeout-minutes.`
      });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (/^permissions\s*:/.test(line)) {
      hasTopLevelPermissions = true;
      if (/\bwrite-all\b/i.test(line)) {
        findings.push({
          file: normalized,
          line: lineNumber,
          ruleId: "workflow-excessive-permissions",
          message: "Workflow permissions must remain read-only."
        });
      }
    }

    if (/^\s*(?:contents|packages|id-token|actions|security-events|pull-requests|issues|checks|deployments|pages|statuses|repository-projects|discussions)\s*:\s*write\b/i.test(line)
      || /^\s*permissions\s*:\s*write-all\b/i.test(line)) {
      findings.push({
        file: normalized,
        line: lineNumber,
        ruleId: "workflow-excessive-permissions",
        message: "Public verification workflows must not request write permissions."
      });
    }

    if (/\bpull_request_target\b/.test(line)) {
      findings.push({
        file: normalized,
        line: lineNumber,
        ruleId: "workflow-untrusted-trigger",
        message: "Public verification workflows must not use pull_request_target."
      });
    }

    if (/\bsecrets\.[A-Za-z0-9_]+\b/.test(line)) {
      findings.push({
        file: normalized,
        line: lineNumber,
        ruleId: "workflow-secret-reference",
        message: "Public verification workflows must not reference deployment secrets."
      });
    }

    if (/\$\{\{[^}]*\b(?:github\.event\.(?:issue|pull_request|comment|review|discussion)\.(?:title|body)|github\.head_ref)\b[^}]*\}\}/.test(line)) {
      findings.push({
        file: normalized,
        line: lineNumber,
        ruleId: "workflow-untrusted-expression",
        message: "Untrusted pull-request or issue metadata must not be interpolated directly in workflow commands."
      });
    }

    const usesMatch = line.match(/^(\s*)(?:-\s*)?uses:\s*["']?([^\s"']+)["']?/);
    if (usesMatch) {
      const indent = usesMatch[1].length;
      const ref = usesMatch[2];
      if (!ref.startsWith("./") && !ref.startsWith("docker://") && !/@[0-9a-f]{40}$/.test(ref)) {
        findings.push({
          file: normalized,
          line: lineNumber,
          ruleId: "workflow-unpinned-action",
          message: "Third-party GitHub Action must be pinned to a full 40-character commit SHA."
        });
      }
      if (/^actions\/checkout@/i.test(ref)) {
        const startsListItem = /^\s*-\s+uses:/.test(line);
        let hasPersistFalse = false;
        for (let j = i + 1; j < lines.length; j++) {
          const next = lines[j];
          const nextTrimmed = next.trim();
          if (!nextTrimmed) continue;
          const nextIndent = next.match(/^(\s*)/)[1].length;
          if (startsListItem ? nextIndent <= indent : (nextIndent < indent || (nextIndent === indent && nextTrimmed.startsWith("-")))) {
            break;
          }
          if (/^\s*persist-credentials:\s*false\b/.test(next)) {
            hasPersistFalse = true;
            break;
          }
        }
        if (!hasPersistFalse) {
          findings.push({
            file: normalized,
            line: lineNumber,
            ruleId: "workflow-persist-credentials",
            message: "actions/checkout must set persist-credentials: false."
          });
        }
      }
    }

    if (/^jobs\s*:/.test(line)) {
      inJobs = true;
      continue;
    }
    if (/^[A-Za-z0-9_-]+\s*:/.test(line) && !/^jobs\s*:/.test(line)) {
      finalizeJob();
      inJobs = false;
      currentJob = null;
      currentJobHasTimeout = false;
      continue;
    }

    if (inJobs) {
      const jobMatch = line.match(/^  ([A-Za-z0-9_-]+)\s*:\s*$/);
      if (jobMatch) {
        finalizeJob();
        currentJob = jobMatch[1];
        currentJobLine = lineNumber;
        currentJobHasTimeout = false;
      } else if (currentJob && /^\s+timeout-minutes\s*:\s*[1-9]\d*\b/.test(line)) {
        currentJobHasTimeout = true;
      }
    }
  }

  finalizeJob();

  if (!hasTopLevelPermissions) {
    findings.push({
      file: normalized,
      line: 1,
      ruleId: "workflow-missing-permissions",
      message: "Workflow must declare explicit top-level permissions."
    });
  }

  return findings;
}

async function collectFiles(dir, baseDir = dir) {
  const results = [];
  const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    const relPath = normalizePath(relative(baseDir, fullPath));
    if (entry.isDirectory()) {
      if (SKIPPED_DIRS.has(entry.name)) continue;
      results.push(...await collectFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      results.push(relPath);
    }
  }
  return results;
}

async function listSourceFiles(rootDir) {
  try {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    const files = [...new Set(out.split("\0").filter(Boolean).map(normalizePath))].sort((a, b) => a.localeCompare(b));
    if (files.length > 0) return files;
  } catch {
    // Fall back to filesystem traversal in non-git temp directories.
  }
  return collectFiles(rootDir, rootDir);
}

async function collectDistFiles(distDir, prefix = "") {
  const files = [];
  const entries = (await readdir(distDir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(distDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectDistFiles(full, rel));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

export async function checkDistArtifacts(distDir) {
  const findings = [];
  let checkedFiles = 0;

  try {
    const info = await stat(distDir);
    if (!info.isDirectory()) {
      return { checkedFiles: 0, findings: [{ file: "dist", line: 0, ruleId: "dist-missing", message: "dist/ directory is missing." }] };
    }
  } catch {
    return { checkedFiles: 0, findings: [{ file: "dist", line: 0, ruleId: "dist-missing", message: "dist/ directory is missing. Run npm run build first." }] };
  }

  const actualFiles = await collectDistFiles(distDir);
  const actualSet = new Set(actualFiles);

  const requiredFiles = [
    "index.html", "styles.css", "app.mjs", "recipes.mjs", "diagnose.mjs", "config.mjs",
    "favicon.svg", "guide.css", ".nojekyll", "404.html", "catalog.json", "sitemap.xml",
    "robots.txt", "llms.txt", "_headers", "release.json",
    "privacy/index.html", "verification/index.html", "contribute/index.html",
    ...recipes.map(recipe => `fixes/${recipe.id}/index.html`)
  ];

  for (const reqFile of requiredFiles) {
    if (!actualSet.has(reqFile)) {
      findings.push({ file: `dist/${reqFile}`, line: 0, ruleId: "dist-missing-file", message: "Required built public asset is missing." });
    }
  }

  if (actualSet.has("release.json")) {
    try {
      const release = JSON.parse(await readFile(join(distDir, "release.json"), "utf8"));
      const manifestFiles = release && typeof release.files === "object" && release.files !== null ? release.files : null;
      if (!manifestFiles) {
        findings.push({ file: "dist/release.json", line: 1, ruleId: "dist-invalid-manifest", message: "release.json is missing a valid files manifest." });
      } else {
        if (release.recipeCount !== recipes.length) {
          findings.push({ file: "dist/release.json", line: 1, ruleId: "dist-recipe-count", message: "release.json recipeCount does not match recipes.mjs." });
        }
        const manifestKeys = new Set(Object.keys(manifestFiles));
        for (const rel of actualFiles) {
          if (rel === "release.json") continue;
          if (!manifestKeys.has(rel)) {
            findings.push({ file: `dist/${rel}`, line: 0, ruleId: "dist-unlisted-file", message: "Built file is not recorded in release.json." });
            continue;
          }
          const bytes = await readFile(join(distDir, ...rel.split("/")));
          const digest = createHash("sha256").update(bytes).digest("hex");
          const expected = manifestFiles[rel];
          if (expected.bytes !== bytes.length || expected.sha256 !== digest) {
            findings.push({ file: `dist/${rel}`, line: 0, ruleId: "dist-digest-mismatch", message: "Built file digest or byte size does not match release.json." });
          }
        }
        for (const key of manifestKeys) {
          if (!actualSet.has(key)) {
            findings.push({ file: `dist/${key}`, line: 0, ruleId: "dist-manifest-orphan", message: "File listed in release.json does not exist in dist/." });
          }
        }
      }
    } catch {
      findings.push({ file: "dist/release.json", line: 1, ruleId: "dist-invalid-manifest", message: "release.json could not be parsed as JSON." });
    }
  }

  if (actualSet.has("_headers")) {
    const headersText = await readFile(join(distDir, "_headers"), "utf8");
    const requiredHeaderTokens = [
      "default-src 'self'",
      "script-src 'self'",
      "connect-src 'none'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'none'",
      "X-Content-Type-Options: nosniff",
      "X-Frame-Options: DENY",
      "Referrer-Policy: no-referrer"
    ];
    for (const token of requiredHeaderTokens) {
      if (!headersText.includes(token)) {
        findings.push({ file: "dist/_headers", line: 1, ruleId: "dist-weak-headers", message: `Missing required security header directive: ${token}` });
      }
    }
  }

  if (actualSet.has("catalog.json")) {
    try {
      const catalog = JSON.parse(await readFile(join(distDir, "catalog.json"), "utf8"));
      if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.recipes) || catalog.recipes.length !== recipes.length) {
        findings.push({ file: "dist/catalog.json", line: 1, ruleId: "dist-catalog-contract", message: "Built catalog.json does not match schemaVersion 1 or recipe count." });
      }
    } catch {
      findings.push({ file: "dist/catalog.json", line: 1, ruleId: "dist-catalog-contract", message: "Built catalog.json could not be parsed." });
    }
  }

  if (actualSet.has("sitemap.xml")) {
    const sitemap = await readFile(join(distDir, "sitemap.xml"), "utf8");
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
    if (locs.length === 0) {
      findings.push({ file: "dist/sitemap.xml", line: 1, ruleId: "dist-sitemap-empty", message: "sitemap.xml contains no URL entries." });
    }
    for (const loc of locs) {
      if (!loc.startsWith(`${PUBLIC_ORIGIN}/`)) {
        findings.push({ file: "dist/sitemap.xml", line: 1, ruleId: "dist-sitemap-origin", message: "sitemap.xml entry does not use the canonical public origin." });
        continue;
      }
      const route = loc.slice(PUBLIC_ORIGIN.length);
      const expectedFile = route === "/" ? "index.html" : `${route.replace(/^\/|\/$/g, "")}/index.html`;
      if (!actualSet.has(expectedFile)) {
        findings.push({ file: "dist/sitemap.xml", line: 1, ruleId: "dist-sitemap-target", message: `sitemap.xml references missing built page: ${expectedFile}` });
      }
    }
  }

  for (const rel of actualFiles) {
    checkedFiles++;
    const distRel = `dist/${rel}`;
    findings.push(...checkFilename(distRel));
    if (!isTextPath(rel)) continue;
    const text = await readFile(join(distDir, ...rel.split("/")), "utf8");
    findings.push(...scanText(text, distRel, { strict: true }));
  }

  return { checkedFiles, findings };
}

export async function runHygieneCheck(options = {}) {
  const rootDir = options.rootDir || fileURLToPath(new URL("../", import.meta.url));
  const includeDist = Boolean(options.includeDist);
  const findings = [];
  let sourceFileCount = 0;
  let workflowFileCount = 0;
  let distFileCount = 0;

  if (!options.distOnly) {
    const files = options.files ? options.files.map(normalizePath) : await listSourceFiles(rootDir);
    for (const rel of files) {
      sourceFileCount++;
      findings.push(...checkFilename(rel));
      const fullPath = join(rootDir, ...rel.split("/"));
      let text;
      try {
        const info = await stat(fullPath);
        if (!info.isFile()) continue;
        if (!isTextPath(rel)) continue;
        text = await readFile(fullPath, "utf8");
      } catch {
        continue;
      }
      findings.push(...scanText(text, rel));
      if (/^\.github\/workflows\/[^/]+\.ya?ml$/i.test(rel)) {
        workflowFileCount++;
        findings.push(...checkWorkflowSecurity(text, rel));
      }
    }
  }

  if (includeDist || options.distOnly) {
    const distResult = await checkDistArtifacts(join(rootDir, "dist"));
    distFileCount = distResult.checkedFiles;
    findings.push(...distResult.findings);
  }

  return {
    ok: findings.length === 0,
    sourceFileCount,
    workflowFileCount,
    distFileCount,
    findings
  };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const distOnly = args.has("--dist");
  const all = args.has("--all");
  const json = args.has("--json");
  const result = await runHygieneCheck({ includeDist: all, distOnly });

  if (json) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } else if (result.ok) {
    const workflowLabel = `${result.workflowFileCount} workflow${result.workflowFileCount === 1 ? "" : "s"}`;
    if (distOnly) {
      console.log(`Dist integrity & hygiene check passed: ${result.distFileCount} built files verified; 0 findings.`);
    } else if (all) {
      console.log(`Public hygiene check passed: ${result.sourceFileCount} source files, ${workflowLabel}, ${result.distFileCount} built files; 0 findings.`);
    } else {
      console.log(`Public hygiene check passed: ${result.sourceFileCount} source files, ${workflowLabel}; 0 findings.`);
    }
  } else {
    for (const finding of result.findings) {
      const location = finding.line ? `${finding.file}:${finding.line}` : finding.file;
      console.error(`[${finding.ruleId}] ${location} - ${finding.message}`);
    }
    console.error(`Public hygiene check failed with ${result.findings.length} finding(s).`);
  }

  process.exitCode = result.ok ? 0 : 1;
}

const isCliEntry = process.argv[1]
  && resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isCliEntry) {
  await main();
}
