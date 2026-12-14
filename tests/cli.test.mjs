import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/diagnose.mjs", import.meta.url));
const limit = 64 * 1024;
const run = (args = [], input = "") => spawnSync(process.execPath, [cli, ...args], {
  input, encoding: "utf8", timeout: 3000, maxBuffer: 256 * 1024
});

test("CLI matched output is machine-readable and does not echo the original log", () => {
  const marker = "customer-private-example-never-return-this";
  const result = run([], "Error: ENOSPC at " + marker);
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.matched, true);
  assert.ok(parsed.results.some(match => match.recipeId === "disk-space-preflight"));
  assert.equal((result.stdout + result.stderr).includes(marker), false);
  assert.ok(result.stdout.endsWith("\n"));
});

test("CLI no-match and invalid-input exits differ without fabricated diagnoses", () => {
  const unknown = run([], "An unrelated application returned an undocumented result");
  assert.equal(unknown.status, 2);
  assert.deepEqual(JSON.parse(unknown.stdout).results, []);
  assert.equal(JSON.parse(unknown.stdout).matched, false);
  for (const input of ["", "  \n\t"]) {
    const empty = run([], input);
    assert.equal(empty.status, 1);
    assert.equal(empty.stdout, "");
    assert.match(empty.stderr, /non-empty error message/i);
  }
});

test("CLI accepts the exact stdin byte limit and rejects larger ASCII or multibyte input", () => {
  const boundary = "ENOSPC " + "x".repeat(limit - Buffer.byteLength("ENOSPC "));
  assert.equal(Buffer.byteLength(boundary), limit);
  assert.equal(run([], boundary).status, 0);
  const oversized = run([], boundary + "x");
  assert.equal(oversized.status, 1);
  assert.equal(oversized.stdout, "");
  assert.match(oversized.stderr, /64 KiB/);
  assert.equal(run([], "é".repeat(limit / 2)).status, 2);
  assert.equal(run([], "é".repeat(limit / 2 + 1)).status, 1);
});

test("CLI reads a regular file, rejects oversized files and directories, and conceals failed-read paths", () => {
  const directory = mkdtempSync(join(tmpdir(), "fix-commons-cli-"));
  try {
    const valid = join(directory, "input.txt");
    const large = join(directory, "large.txt");
    const missing = join(directory, "private-name-that-should-not-be-returned.txt");
    writeFileSync(valid, "Waiting for status to be reported");
    writeFileSync(large, "x".repeat(limit + 1));
    const successful = run([valid]);
    assert.equal(successful.status, 0, successful.stderr);
    assert.ok(JSON.parse(successful.stdout).results.some(match => match.recipeId === "required-checks-skipped"));
    for (const path of [large, directory]) {
      const invalid = run([path]);
      assert.equal(invalid.status, 1);
      assert.equal(invalid.stdout, "");
      assert.match(invalid.stderr, /regular file.*64 KiB/i);
    }
    const notFound = run([missing]);
    assert.equal(notFound.status, 1);
    assert.equal(notFound.stdout, "");
    assert.match(notFound.stderr, /Could not read the input file/);
    assert.equal(notFound.stderr.includes("private-name-that-should-not-be-returned"), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("CLI refuses extra arguments before reading a file", () => {
  const result = run(["one-missing-file", "another-missing-file"]);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Pass one file path/);
  assert.equal(result.stderr.includes("one-missing-file"), false);
});
