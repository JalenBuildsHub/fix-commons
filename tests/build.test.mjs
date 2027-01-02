import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { recipes } from "../recipes.mjs";
import { checkDistArtifacts } from "../scripts/check-hygiene.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const VALID_SHA = "0123456789abcdef0123456789abcdef01234567";

function createBuildWorkspace() {
  const temp = mkdtempSync(join(tmpdir(), "fix-commons-build-test-"));
  const rootFiles = [
    "index.html", "styles.css", "app.mjs", "recipes.mjs", "diagnose.mjs",
    "config.mjs", "favicon.svg", "PRIVACY.md", "VERIFICATION.md", "CONTRIBUTING.md"
  ];
  for (const file of rootFiles) copyFileSync(join(root, file), join(temp, file));
  mkdirSync(join(temp, "scripts"));
  copyFileSync(join(root, "scripts", "build.mjs"), join(temp, "scripts", "build.mjs"));
  return temp;
}

function runBuild(workspace, revision = VALID_SHA) {
  return spawnSync(process.execPath, [join(workspace, "scripts", "build.mjs")], {
    encoding: "utf8",
    timeout: 5000,
    env: { ...process.env, FIX_COMMONS_SOURCE_REVISION: revision }
  });
}

test("build produces reproducible public assets that pass digest, header, sitemap, and zero-leak checks", async () => {
  const temp = createBuildWorkspace();
  try {
    const first = runBuild(temp, VALID_SHA);
    assert.equal(first.status, 0, first.stderr);
    const distDir = join(temp, "dist");
    const firstRelease = readFileSync(join(distDir, "release.json"), "utf8");
    const firstCatalog = readFileSync(join(distDir, "catalog.json"), "utf8");

    const distAudit = await checkDistArtifacts(distDir);
    assert.equal(distAudit.findings.length, 0, JSON.stringify(distAudit.findings, null, 2));
    assert.equal(distAudit.checkedFiles, 19 + recipes.length);

    const homepage = readFileSync(join(distDir, "index.html"), "utf8");
    for (const recipe of recipes) {
      assert.ok(homepage.includes(`/fixes/${recipe.id}/`), `Missing static recipe link for ${recipe.id}`);
      const page = readFileSync(join(distDir, "fixes", recipe.id, "index.html"), "utf8");
      assert.ok(page.includes(`https://fixes.nymrel.com/fixes/${recipe.id}/`));
      assert.equal(page.includes("<script src="), false);
    }

    const second = runBuild(temp, VALID_SHA);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(readFileSync(join(distDir, "release.json"), "utf8"), firstRelease);
    assert.equal(readFileSync(join(distDir, "catalog.json"), "utf8"), firstCatalog);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("build rejects invalid source revisions fail-closed", () => {
  const temp = createBuildWorkspace();
  try {
    for (const badRevision of ["not-a-sha", "ABCDEF0123456789ABCDEF0123456789ABCDEF01", "1234567", "../main"]) {
      const result = runBuild(temp, badRevision);
      assert.notEqual(result.status, 0, badRevision);
      assert.match(result.stderr, /Invalid source revision/);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("dist verification catches tampered digests, missing files, weakened headers, unlisted files, and leaks", async () => {
  const temp = createBuildWorkspace();
  try {
    const built = runBuild(temp, VALID_SHA);
    assert.equal(built.status, 0, built.stderr);
    const distDir = join(temp, "dist");

    // 1. Tamper with a built file without updating release.json.
    writeFileSync(join(distDir, "robots.txt"), "User-agent: *\nDisallow: /\n");
    let audit = await checkDistArtifacts(distDir);
    assert.ok(audit.findings.some(f => f.ruleId === "dist-digest-mismatch"));

    // 2. Add an unlisted file containing a private hostname leak.
    const leakedHost = ["staging-app", "workers", "dev"].join(".");
    writeFileSync(join(distDir, "extra.txt"), `https://${leakedHost}/`);
    audit = await checkDistArtifacts(distDir);
    assert.ok(audit.findings.some(f => f.ruleId === "dist-unlisted-file"));
    assert.ok(audit.findings.some(f => f.ruleId === "private-infra-host"));
    assert.equal(JSON.stringify(audit.findings).includes(leakedHost), false);

    // 3. Weaken _headers CSP and delete a required file.
    writeFileSync(join(distDir, "_headers"), "/*\n  X-Content-Type-Options: nosniff\n");
    unlinkSync(join(distDir, "404.html"));
    audit = await checkDistArtifacts(distDir);
    assert.ok(audit.findings.some(f => f.ruleId === "dist-weak-headers"));
    assert.ok(audit.findings.some(f => f.ruleId === "dist-missing-file"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
