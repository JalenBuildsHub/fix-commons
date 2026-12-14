import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recipes } from "../recipes.mjs";

const sourceHosts = new Set(["docs.github.com", "github.com", "github.blog", "blog.github.com", "docs.python.org"]);

test("all launch recipes have explicit applicability, verification, rollback and honest status", () => {
  assert.equal(recipes.length, 9);
  const ids = new Set(recipes.map(recipe => recipe.id));
  assert.equal(ids.size, recipes.length);
  for (const recipe of recipes) {
    for (const field of ["id", "title", "summary", "category", "applicability", "explanation", "rollback"]) {
      assert.equal(typeof recipe[field], "string", recipe.id + "." + field);
      assert.ok(recipe[field].trim().length > 0, recipe.id + "." + field);
    }
    assert.equal(recipe.status, "documented", "Do not upgrade a badge without recipe-specific evidence");
    assert.match(recipe.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
    for (const field of ["tags", "symptoms", "steps", "verification", "caveats"]) {
      assert.ok(Array.isArray(recipe[field]) && recipe[field].length > 0);
      assert.ok(recipe[field].every(value => typeof value === "string" && value.trim()));
    }
    assert.ok(recipe.patch.filename && recipe.patch.language && recipe.patch.code);
    assert.ok(recipe.evidence.length > 0);
    for (const item of recipe.evidence) assert.ok(item.label && item.detail);
    for (const id of recipe.related) assert.ok(ids.has(id), id);
  }
});

test("references point to primary public sources without credentials or tracking", () => {
  for (const recipe of recipes) {
    assert.ok(recipe.sources.length > 0);
    for (const source of recipe.sources) {
      assert.ok(source.label);
      const url = new URL(source.url);
      assert.equal(url.protocol, "https:");
      assert.ok(sourceHosts.has(url.hostname), source.url);
      assert.equal(url.username, "");
      assert.equal(url.password, "");
      assert.equal(url.search, "");
      if (url.hostname === "github.com") assert.ok(url.pathname.startsWith("/rhysd/actionlint/"));
    }
  }
});

test("public catalog contains no private project examples or invented proof receipts", () => {
  const serialized = JSON.stringify(recipes);
  assert.doesNotMatch(serialized, /https:\/\/github\.com\/[^/]+\/[^/]+\/(?:actions\/runs|pull|issues)\//i);
  assert.doesNotMatch(serialized, /github_pat_[A-Za-z0-9_]{20}|ghp_[A-Za-z0-9]{20}/);
  const receipt = JSON.parse(recipes.find(recipe => recipe.id === "evidence-retention").patch.code);
  assert.equal(receipt.status, "unverified");
  assert.equal(receipt.commitSha, null);
  assert.equal(receipt.runUrl, null);
});

test("concurrency example emits valid expression delimiters and retains safe grouping", () => {
  const code = recipes.find(recipe => recipe.id === "superseded-ci").patch.code;
  assert.ok(code.includes("$" + "{{ github.workflow }}"));
  assert.ok(code.includes("$" + "{{ github.event.pull_request.number || github.ref }}"));
  assert.ok(code.includes("cancel-in-progress: true"));
  assert.ok(!code.includes("queue: max"));
});

test("the shipped disk preflight passes and fails its actual configured threshold", () => {
  const code = recipes.find(recipe => recipe.id === "disk-space-preflight").patch.code;
  const script = code.split("  run: |\n")[1].split("\n").map(line => line.slice(4)).join("\n");
  const directory = mkdtempSync(join(tmpdir(), "fix-commons-capacity-"));
  const executable = process.platform === "win32" ? "python" : "python3";
  try {
    const env = { ...process.env, GITHUB_WORKSPACE: join(directory, "not-created-yet") };
    const enough = spawnSync(executable, ["-c", script], { env: { ...env, MIN_FREE_GIB: "0" }, encoding: "utf8" });
    assert.equal(enough.status, 0, enough.stderr || String(enough.error || ""));
    assert.match(enough.stdout, /Available GiB:/);
    const tooMuch = spawnSync(executable, ["-c", script], { env: { ...env, MIN_FREE_GIB: "999999999" }, encoding: "utf8" });
    assert.notEqual(tooMuch.status, 0);
    assert.match(tooMuch.stderr, /Insufficient free space/);
    const missing = spawnSync(executable, ["-c", script], { env: { ...env, GITHUB_WORKSPACE: "", MIN_FREE_GIB: "0" }, encoding: "utf8" });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /GITHUB_WORKSPACE is unavailable/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
