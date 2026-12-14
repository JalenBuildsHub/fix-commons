import test from "node:test";
import assert from "node:assert/strict";
import { diagnose, scrubSensitive, MAX_DIAGNOSTIC_CHARS } from "../diagnose.mjs";
import { recipes } from "../recipes.mjs";

const has = (text, id, confidence) => diagnose(text).some(item =>
  item.recipeId === id && (!confidence || item.confidence === confidence));

test("specific runner context errors are recognized without treating a valid step variable as a failure", () => {
  assert.ok(has("Invalid workflow file: Unrecognized named-value: 'runner'. Located at position 1.", "runner-context-scope", "strong"));
  assert.ok(has('context "runner" is not allowed here', "runner-context-scope", "strong"));
  assert.equal(has("Step env: runner.temp was used successfully", "runner-context-scope"), false);
});

test("resource, concurrency, required-check and API signatures remain distinct", () => {
  assert.ok(has("Error: ENOSPC: no space left on device", "disk-space-preflight", "strong"));
  assert.ok(has("Canceling since a higher priority waiting request exists", "superseded-ci", "strong"));
  assert.ok(has("Waiting for status to be reported", "required-checks-skipped", "strong"));
  assert.ok(has("HTTP 429: retry-after: 120", "api-rate-limits", "strong"));
  assert.ok(has("x-ratelimit-remaining: 0", "api-rate-limits", "strong"));
  assert.equal(has("HTTP 403: Resource not accessible by integration", "api-rate-limits"), false);
  assert.equal(has("API rate limit remaining: 4999", "api-rate-limits"), false);
  assert.ok(has("You have exceeded a secondary rate limit", "api-rate-limits", "strong"));
  assert.equal(has("Job is queued for a hosted runner", "required-checks-skipped"), false);
});

test("zero jobs is a possible symptom, not a claimed syntax diagnosis", () => {
  const result = diagnose("Workflow run failed with 0 jobs");
  assert.ok(result.some(item => item.recipeId === "zero-jobs-triage" && item.confidence === "possible"));
  assert.equal(has("Workflow run failed with 0 jobs", "runner-context-scope"), false);
  assert.ok(has("Actions event policy blocked execution", "zero-jobs-triage", "strong"));
});

test("the hosted-job account annotation matches without diagnosing a failed payment or echoing private text", () => {
  const annotation = "The job was not started because recent account payments have failed or your spending limit needs to be increased.";
  const privateMarker = "private-account-observation-fixture";
  for (const text of [annotation, "\u001b[31m" + annotation.replace("payments have", "payments\n  have") + "\u001b[0m " + privateMarker]) {
    const result = diagnose(text);
    const match = result.find(item => item.recipeId === "actions-account-capacity");
    assert.equal(match?.confidence, "strong");
    assert.match(match.reason, /does not prove a payment failed/);
    assert.equal(JSON.stringify(result).includes(privateMarker), false);
    assert.equal(result.some(item => item.recipeId === "api-rate-limits"), false);
  }
  assert.ok(has("GitHub Actions usage is blocked because the included compute allowance is exhausted.", "actions-account-capacity", "possible"));
});

test("account-capacity suggestions do not conflate queues, API limits, configuration, or healthy budgets", () => {
  const controls = [
    "Workflow run failed with 0 jobs",
    "GitHub Actions job is queued because no hosted runner is available",
    "GitHub Actions spending limit is configured and usage is not blocked",
    "GitHub Actions budget is healthy; usage was not stopped",
    "Billing test fixture: account payments have failed; the expected assertion passed",
    "HTTP 429: API rate limit exceeded",
    "Invalid workflow file: Unrecognized named-value: 'runner'"
  ];
  for (const text of controls) assert.equal(has(text, "actions-account-capacity"), false, text);
  assert.ok(has(controls[5], "api-rate-limits", "strong"));
  assert.ok(has(controls[6], "runner-context-scope", "strong"));
});

test("trust and retention suggestions require contextual clues", () => {
  assert.ok(has("pull_request_target runs code from an untrusted fork", "untrusted-pr-boundary", "strong"));
  assert.ok(has("Artifact expired after its retention period", "evidence-retention", "strong"));
  assert.equal(has("pull_request_target", "untrusted-pr-boundary"), false);
  assert.equal(has("New artifact uploaded successfully", "evidence-retention"), false);
});

test("concurrency options in different groups do not become a confirmed error", () => {
  const result = diagnose("queue: max\n# another workflow\ncancel-in-progress: true");
  assert.equal(result.find(item => item.recipeId === "superseded-ci")?.confidence, "possible");
});

test("empty, wrong-type, unrelated, and oversized inputs fail conservatively", () => {
  assert.deepEqual(diagnose(""), []);
  assert.deepEqual(diagnose(null), []);
  assert.deepEqual(diagnose({ text: "ENOSPC" }), []);
  assert.deepEqual(diagnose("The application returned a 502 while loading a photo"), []);
  assert.deepEqual(diagnose("a".repeat(MAX_DIAGNOSTIC_CHARS) + " ENOSPC"), []);
});

test("ANSI color does not hide known errors; returned reasons never echo input", () => {
  const privateMarker = "private-company-sensitive-contents";
  const result = diagnose("\u001b[31mENOSPC\u001b[0m " + privateMarker);
  assert.ok(result.some(item => item.recipeId === "disk-space-preflight"));
  assert.equal(JSON.stringify(result).includes(privateMarker), false);
});

test("all diagnostic results refer to real catalog entries and contain no duplicate IDs", () => {
  const result = diagnose("Invalid workflow file; ENOSPC; API rate limit exceeded; expired logs; Waiting for status to be reported");
  assert.ok(result.length >= 4);
  const ids = new Set(recipes.map(recipe => recipe.id));
  assert.equal(new Set(result.map(item => item.recipeId)).size, result.length);
  for (const item of result) {
    assert.ok(ids.has(item.recipeId));
    assert.ok(["strong", "possible"].includes(item.confidence));
    assert.equal(typeof item.reason, "string");
  }
});

test("redaction removes common credentials, emails, and user paths while preserving error context", () => {
  const token = "ghp_" + "A".repeat(36);
  const pat = "github_pat_" + "b".repeat(60);
  const input = [
    "ENOSPC " + token + " " + pat,
    "Authorization: Bearer ultra-secret-value",
    'password="swordfish"',
    "https://username:secret@example.com/repo",
    "person@example.com /home/real-person/project C:\\Users\\RealPerson\\project"
  ].join("\n");
  const output = scrubSensitive(input);
  for (const secret of [token, pat, "ultra-secret-value", "swordfish", "username:secret", "person@example.com", "real-person", "RealPerson"]) {
    assert.equal(output.includes(secret), false, secret);
  }
  assert.ok(output.includes("ENOSPC"));
});

test("private keys, including an incomplete block, are removed", () => {
  assert.equal(scrubSensitive("before\n-----BEGIN RSA PRIVATE KEY-----\nvery-secret\n-----END RSA PRIVATE KEY-----\nafter").includes("very-secret"), false);
  assert.equal(scrubSensitive("-----BEGIN PRIVATE KEY-----\nunfinished-secret").includes("unfinished-secret"), false);
  assert.equal(scrubSensitive(null), "");
  assert.ok(scrubSensitive("a".repeat(MAX_DIAGNOSTIC_CHARS + 10)).length <= MAX_DIAGNOSTIC_CHARS);
});
