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

test("disk phase is explicit without assuming an in-job preflight can execute", () => {
  const find = text => diagnose(text).find(x => x.recipeId === "disk-space-preflight");
  const marker = "synthetic-unrelated-log-marker";
  for (const text of [
    "Runner initialization failed before any workflow step; diagnostic log: No space left on device",
    "No space left on device before the first workflow step",
    "runner initialization failure: ENOSPC"
  ]) {
    const result = find(text + " " + marker);
    assert.equal(result.confidence, "strong");
    assert.match(result.reason, /in-job preflight cannot run/);
    assert.match(result.reason, /Confirm the failed phase/);
    assert.ok(!JSON.stringify(result).includes(marker));
  }
  for (const text of ["during build: ENOSPC", "during checkout: No space left on device", "final link failed: No space left on device", "executing workflow step: ENOSPC"]) {
    assert.match(find(text).reason, /Text suggests an executing-job phase[.] A storage-exhaustion signature was found[.] Confirm the affected volume and measure its free space[.]/);
  }
  for (const text of [
    "ENOSPC",
    "build failed: ENOSPC",
    "No space left on device; before any workflow step; during build",
    "No space left on device; not before any workflow step",
    "disk low space"
  ]) {
    assert.match(find(text).reason, /phase is uncertain or conflicting/);
    assert.match(find(text).reason, /Do not apply the example preflight/);
  }
  assert.equal(find("runner initialization failed before any workflow step"), undefined);
  assert.equal(find("build failed: unrelated test assertion"), undefined);
  const recipe = recipes.find(x=>x.id==="disk-space-preflight");
  assert.match(recipe.applicability, /before any step, the example cannot execute/);
  assert.match(recipe.steps[0], /Do not add an in-job step as a remedy/);
  assert.equal(recipe.status, "documented");
});

test("phase detection treats disclaimers, generic build labels and pre-step clues conservatively", () => {
  const find = text => diagnose(text).find(x => x.recipeId === "disk-space-preflight");
  // Independently planted false paths reproduced on candidate V1.
  for (const text of [
    "ENOSPC; not during build",
    "ENOSPC; build error ruled out",
    "ENOSPC; did not happen during checkout",
    "ENOSPC; not a build error",
    "No space left on device; runner initialization failure ruled out",
    "ENOSPC; runner initialization failed to reproduce previous failure",
    'ENOSPC; "during checkout"',
    'ENOSPC; quoted runner initialization failed',
    "ENOSPC; before any workflow step; final link failed",
    "ENOSPC; cannot confirm whether during checkout",
    "ENOSPC; build failed"
  ]) assert.match(find(text).reason, /phase is uncertain or conflicting/, text);
  for (const text of [
    "ENOSPC; no workflow steps ran; build failed",
    "ENOSPC: build failed while acquiring runner; zero steps executed",
    "ENOSPC; runner failed to start. Build failed",
    "ENOSPC; zero workflow steps ran",
    "ENOSPC; 0 steps executed"
  ]) assert.match(find(text).reason, /in-job preflight cannot run/, text);
  for (const text of ["ENOSPC during checkout", "No space left on device: final link failed", "ENOSPC; running workflow step", "not enough space on disk during checkout"]) {
    assert.match(find(text).reason, /Text suggests an executing-job phase[.] A storage-exhaustion signature was found[.] Confirm the affected volume and measure its free space[.]/);
  }
  assert.equal(find("build error ruled out"), undefined);
  assert.equal(find("runner failed to start"), undefined);
});

test("every matched disk reason has external phase proof guard independent of heuristic", () => {
  const cases = [
    ["ENOSPC; no workflow step has started; report says during build", "uncertain"],
    ["ENOSPC; zero workflow steps were executed; during build", "uncertain"],
    ["ENOSPC; failed before first workflow step; during build", "uncertain"],
    ["ENOSPC; failed without executing a workflow step", "startup"],
    ["ENOSPC; “during checkout”", "uncertain"],
    ["ENOSPC; allegedly during build", "uncertain"],
    ["ENOSPC; example of a failure during checkout", "uncertain"],
    ["ENOSPC; during checkout", "job"],
    ["ENOSPC; no workflow steps were executed", "startup"],
    ["ENOSPC; build failed", "uncertain"],
    ["disk capacity low; after checkout", "job"],
    ["disk low space", "uncertain"]
  ];
  const guard = "Apply the example only when the actual workflow step execution is independently verified in the run annotation or step record; pasted text alone is not admission.";
  const marker = "fictional-untrusted-marker-v3";
  for (const [text,phase] of cases) {
    const result = diagnose(text+" "+marker).find(x=>x.recipeId==="disk-space-preflight");
    assert.ok(result, text);
    assert.ok(result.reason.endsWith(guard), text);
    assert.ok(!JSON.stringify(result).includes(marker), text);
    if(phase==="uncertain") assert.match(result.reason,/phase is uncertain or conflicting/,text);
    if(phase==="startup") assert.match(result.reason,/in-job preflight cannot run/,text);
    if(phase==="job") assert.match(result.reason,/Text suggests an executing-job phase/,text);
  }
});
