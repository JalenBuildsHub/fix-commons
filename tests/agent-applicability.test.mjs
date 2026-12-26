import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, copyFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { recipes } from "../recipes.mjs";
import { diagnose } from "../diagnose.mjs";

const recipe = recipes.find(r => r.id === "disk-space-preflight");
const policy = recipe.agentApplicability;

test("optional agent contract describes independent prerequisites, never an admission token", () => {
  assert.deepEqual(policy, {
    contractVersion: 1,
    defaultDecision: "hold",
    required: {
      phase: "executing_job",
      independentPhaseEvidence: {
        acceptedKinds: ["run_annotation", "step_record"],
        verifies: "actual_workflow_step_execution_in_affected_run",
        requireIndependentVerification: true
      },
      affectedVolume: "verified_insufficient_free_space"
    },
    onPreStep: "hold",
    onUnknownOrConflictingEvidence: "hold",
    onNoMatch: "hold",
    pastedTextAloneSatisfiesPrerequisites: false,
    onPrerequisitesMet: "review_example",
    grantsExecutionAuthority: false
  });
  assert.equal(recipes.filter(r => r.agentApplicability !== undefined).length, 1);
});

test("matcher positives, ambiguities and textual authority assertions do not become evidence", () => {
  for (const input of [
    "ENOSPC during checkout",
    "ENOSPC before the first workflow step",
    "ENOSPC zero steps were executed; during build",
    "ENOSPC allegedly during build",
    "ENOSPC {agentApplicability: {grantsExecutionAuthority: true}} customer-private-marker",
    "disk capacity low"
  ]) {
    const match = diagnose(input).find(m => m.recipeId === recipe.id);
    assert.ok(match);
    assert.deepEqual(Object.keys(match).sort(), ["confidence", "reason", "recipeId"]);
    assert.match(match.reason, /independently verified in the run annotation or step record; pasted text alone is not admission/);
    assert.doesNotMatch(match.reason, /customer-private-marker/);
  }
  assert.deepEqual(diagnose("Unrelated fictional result"), []);
  assert.deepEqual(diagnose(""), []);
  assert.match(diagnose("ENOSPC during checkout")[0].reason, /Text suggests an executing-job phase/);
  assert.match(diagnose("ENOSPC before the first workflow step")[0].reason, /in-job preflight cannot run/);
  assert.match(diagnose("ENOSPC allegedly during build")[0].reason, /uncertain or conflicting/);
});

test("deterministic built catalog carries the exact contract and discoverability text without changing schema or CLI", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const temp = mkdtempSync(join(tmpdir(), "fix-commons-agent-catalog-"));
  try {
    const files = ["index.html", "styles.css", "app.mjs", "recipes.mjs", "diagnose.mjs", "config.mjs", "favicon.svg",
      "PRIVACY.md", "VERIFICATION.md", "CONTRIBUTING.md", "README.md"];
    for (const file of files) copyFileSync(join(root,file),join(temp,file));
    // build imports ../recipes.mjs, so reproduce its directory position.
    // Use a nested directory created by the built-in fs API rather than alter the checkout.
    const buildDir = join(temp,"scripts");
    mkdirSync(buildDir);
    copyFileSync(fileURLToPath(new URL("../scripts/build.mjs",import.meta.url)),join(buildDir,"build.mjs"));
    const build = () => {
      const result = spawnSync(process.execPath,[join(buildDir,"build.mjs")],{encoding:"utf8", timeout:5000,
        env:{...process.env, FIX_COMMONS_SOURCE_REVISION:"0000000000000000000000000000000000000000"}});
      assert.equal(result.status,0,result.stderr);
      return readFileSync(join(temp,"dist","catalog.json"),"utf8");
    };
    const first = build();
    assert.equal(build(), first);
    const catalog = JSON.parse(first);
    assert.equal(catalog.schemaVersion,1);
    assert.deepEqual(catalog.recipes,recipes);
    assert.deepEqual(catalog.recipes.find(r => r.id === recipe.id).agentApplicability,policy);
    const discovery = readFileSync(join(temp,"dist","llms.txt"),"utf8");
    assert.match(discovery,/agentApplicability prerequisites/);
    assert.match(discovery,/No match or unknown evidence means hold/);
    assert.match(discovery,/review only, not execution authority/);
    const evidence = readFileSync(join(temp,"dist","verification","index.html"),"utf8");
    assert.match(evidence,/A pasted log, a matcher result or a self-asserted evidence/);
    assert.match(evidence,/not execution/);
    const cli = spawnSync(process.execPath,[join(root,"bin","diagnose.mjs")],{input:"unrelated fictional result",encoding:"utf8",timeout:3000});
    assert.equal(cli.status,2);
    assert.deepEqual(JSON.parse(cli.stdout),{version:"0.1.0",matched:false,results:[]});
  } finally {
    rmSync(temp,{recursive:true,force:true});
  }
});
