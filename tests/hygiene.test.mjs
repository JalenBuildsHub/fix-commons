import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  scanText,
  checkFilename,
  checkWorkflowSecurity,
  runHygieneCheck
} from "../scripts/check-hygiene.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

test("source scanner detects local paths, credentials, private hosts, and unapproved emails without echoing values", () => {
  const winPath = ["C:", "Users", "alice-dev", "workspace"].join("\\");
  const unixPath = ["", "home", "alice-dev", "repo"].join("/");
  const uncPath = ["", "", "workstation01", "shared"].join("\\");
  const ghToken = "ghp_" + "9".repeat(36);
  const ghPat = "github_pat_" + "z".repeat(40);
  const awsKey = "AKIA" + "0123456789ABCDEF";
  const apiKey = "sk-" + "live-" + "a1b2c3d4e5f6g7h8i9j0k1l2";
  const jwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"].join(".");
  const pem = ["-----" + "BEGIN RSA PRIVATE KEY-----", "MIIEowIBAAKCAQEA", "-----" + "END RSA PRIVATE KEY-----"].join("\n");
  const credUrl = ["https://", "deploy-user", ":", "topsecret99", "@git.example.net/org/repo"].join("");
  const authHeader = ["Authorization:", "Bearer", "super-secret-bearer-token-99"].join(" ");
  const workerHost = ["private-api", "workers", "dev"].join(".");
  const supabaseHost = ["abcdef1234", "supabase", "co"].join(".");
  const privateIp = ["192", "168", "1", "42"].join(".");
  const email = ["private-person", "company.invalid"].join("@");

  const cases = [
    [winPath, "local-user-path"],
    [unixPath, "local-user-path"],
    [uncPath, "local-user-path"],
    [ghToken, "secret-material"],
    [ghPat, "secret-material"],
    [awsKey, "secret-material"],
    [apiKey, "secret-material"],
    [jwt, "secret-material"],
    [pem, "secret-material"],
    [credUrl, "secret-material"],
    [authHeader, "secret-material"],
    [`https://${workerHost}/api`, "private-infra-host"],
    [`https://${supabaseHost}/rest/v1`, "private-infra-host"],
    [`http://${privateIp}:8080`, "private-infra-host"],
    [email, "unapproved-email"]
  ];

  for (const [sample, expectedRule] of cases) {
    const findings = scanText(sample, "docs/sample.md");
    assert.ok(findings.some(f => f.ruleId === expectedRule), `Expected ${expectedRule}`);
    const serialized = JSON.stringify(findings);
    for (const secretFragment of [
      "alice-dev", "workstation01", ghToken, ghPat, awsKey, apiKey, jwt,
      "topsecret99", "super-secret-bearer-token-99", workerHost, supabaseHost,
      privateIp, "private-person"
    ]) {
      assert.equal(serialized.includes(secretFragment), false, `Finding echoed sensitive value: ${expectedRule}`);
    }
  }
});

test("source scanner allows documented public contact and loopback while keeping test fixture scope strict", () => {
  const publicEmail = ["contact", "nymrel.com"].join("@");
  assert.deepEqual(scanText(`Contact ${publicEmail} for security reports.`, "SECURITY.md"), []);
  assert.deepEqual(scanText(`Contact ${publicEmail} for privacy requests.`, "PRIVACY.md"), []);
  assert.deepEqual(scanText("Open http://127.0.0.1:4173/ locally.", "README.md"), []);
  assert.deepEqual(scanText("https://fixes.nymrel.com/catalog.json", "scripts/build.mjs"), []);

  // Public contact email is not silently allowed in arbitrary source files.
  assert.ok(scanText(`Owner: ${publicEmail}`, "recipes.mjs").some(f => f.ruleId === "unapproved-email"));

  // Non-placeholder paths and emails still fail even inside tests/diagnose.test.mjs.
  const leakedUser = ["C:", "Users", "SomeoneReal", "project"].join("\\");
  const leakedEmail = ["real-staff", "company.org"].join("@");
  assert.ok(scanText(leakedUser, "tests/diagnose.test.mjs").some(f => f.ruleId === "local-user-path"));
  assert.ok(scanText(leakedEmail, "tests/diagnose.test.mjs").some(f => f.ruleId === "unapproved-email"));
  assert.ok(scanText("-----" + "BEGIN PRIVATE KEY-----\nMIIEvQIBADAN", "tests/diagnose.test.mjs").some(f => f.ruleId === "secret-material"));
});

test("forbidden filename guard blocks env, key, ssh, npmrc, and private release files", () => {
  for (const bad of [".env", ".env.local", "certs/server.pem", "keys/id_ed25519", ".npmrc", "release-private/bundle.json"]) {
    assert.ok(checkFilename(bad).some(f => f.ruleId === "forbidden-file"), bad);
  }
  for (const good of [".env.example", "README.md", "scripts/check-hygiene.mjs", ".github/workflows/verify.yml"]) {
    assert.deepEqual(checkFilename(good), [], good);
  }
});

test("workflow security audit passes the shipped Verify workflow and flags unsafe patterns", () => {
  const realWorkflow = readFileSync(join(root, ".github", "workflows", "verify.yml"), "utf8");
  assert.deepEqual(checkWorkflowSecurity(realWorkflow, ".github/workflows/verify.yml"), []);

  const namedCheckoutStep = [
    "name: Named checkout",
    "on:",
    "  pull_request:",
    "permissions:",
    "  contents: read",
    "jobs:",
    "  check:",
    "    runs-on: ubuntu-latest",
    "    timeout-minutes: 5",
    "    steps:",
    "      - name: Checkout repository",
    "        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803",
    "        with:",
    "          persist-credentials: false"
  ].join("\n");
  assert.deepEqual(checkWorkflowSecurity(namedCheckoutStep, ".github/workflows/named.yml"), []);

  const unsafeWorkflow = [
    "name: Unsafe",
    "on:",
    "  pull_request_target:",
    "jobs:",
    "  build:",
    "    runs-on: ubuntu-latest",
    "    permissions:",
    "      contents: write",
    "    steps:",
    "      - uses: actions/checkout@v4",
    "      - name: Print title",
    "        env:",
    "          TOKEN: $" + "{{ secrets.DEPLOY_TOKEN }}",
    "        run: echo $" + "{{ github.event.pull_request.title }}"
  ].join("\n");

  const findings = checkWorkflowSecurity(unsafeWorkflow, ".github/workflows/unsafe.yml");
  const rules = new Set(findings.map(f => f.ruleId));
  for (const expected of [
    "workflow-missing-permissions",
    "workflow-excessive-permissions",
    "workflow-untrusted-trigger",
    "workflow-unpinned-action",
    "workflow-persist-credentials",
    "workflow-missing-timeout",
    "workflow-secret-reference",
    "workflow-untrusted-expression"
  ]) {
    assert.ok(rules.has(expected), `Expected ${expected} in ${[...rules].join(", ")}`);
  }
});

test("entire tracked repository passes public hygiene and workflow security audit", async () => {
  const result = await runHygieneCheck({ rootDir: root });
  assert.equal(result.ok, true, JSON.stringify(result.findings, null, 2));
  assert.ok(result.sourceFileCount >= 30);
  assert.ok(result.workflowFileCount >= 1);
});

test("hygiene CLI outputs machine-readable pass JSON with exit code 0", () => {
  const cli = spawnSync(process.execPath, [join(root, "scripts", "check-hygiene.mjs"), "--json"], {
    cwd: root,
    encoding: "utf8",
    timeout: 5000
  });
  assert.equal(cli.status, 0, cli.stderr);
  const parsed = JSON.parse(cli.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.findings, []);
  assert.ok(parsed.sourceFileCount >= 30);
  assert.ok(parsed.workflowFileCount >= 1);
});
