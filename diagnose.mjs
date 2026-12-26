// Deterministic local suggestions. This module never sends input anywhere.
export const MAX_DIAGNOSTIC_CHARS = 100_000;

function boundedText(value) {
  return typeof value === "string" ? value.slice(0, MAX_DIAGNOSTIC_CHARS) : "";
}

function normalize(value) {
  return boundedText(value)
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\r\n?/g, "\n")
    .toLowerCase();
}

// The disk signature recognizes a symptom, not an applicable repair.
// Explicitly distinguish a step that can execute from runner startup.
function diskStageReason(text, fallback) {
  // These are hints only. All paths share one independent-evidence guard.
  const beforeStep = /\bbefore (?:any|(?:the )?first) workflow step\b|\brunner initialization (?:failed|failure)\b|\b(?:no|zero|0) (?:workflow )?steps? (?:(?:has|have|was|were) )?(?:ran|executed|started)\b|\bwithout executing (?:a |any |the )?workflow step\b|\brunner failed to start\b|\bfailed while acquiring (?:a |the )?runner\b|\brunner acquisition (?:failed|failure)\b/.test(text);
  const jobText = text.replace(/\bwithout executing (?:a |any |the )?workflow step\b|\b(?:no|zero|0) (?:workflow )?steps? (?:(?:has|have|was|were) )?(?:ran|executed|started)\b/g, " ");
  const duringJob = /\b(?:during|after) (?:the )?(?:checkout|build|dependency installation|artifact upload)\b|\bfinal link failed\b|\b(?:executing|running) (?:a |the )?workflow step\b|\bworkflow step (?:has )?started\b/.test(jobText);
  const phaseText = text.replace(/\bnot enough (?:free |disk )?space (?:on|left)\b/g, " ");
  const disclaimed = /\b(?:not|never|did not|didn't|ruled out|failed to reproduce|cannot confirm|unconfirmed|hypothetical|quoted|disclaimed|allegedly|example)\b/.test(phaseText)
    || /["'\x60“”‘’][^"'\x60“”‘’\n]{0,100}\b(?:during|after|before|runner initialization|runner acquisition|runner failed to start|final link failed|workflow step|zero steps|no steps)\b[^"'\x60“”‘’\n]{0,100}["'\x60“”‘’]/.test(text);
  let reason;
  if (beforeStep && !duringJob && !disclaimed) {
    reason = "Storage pressure appears during runner startup before workflow steps. Confirm the failed phase from the run annotation; an in-job preflight cannot run then. Preserve runner evidence and use the provider's support path or investigate the self-hosted runner.";
  } else if (duringJob && !beforeStep && !disclaimed) {
    reason = "Text suggests an executing-job phase. " + fallback;
  } else {
    reason = "A storage-pressure signature was found, but the failed phase is uncertain or conflicting. Check whether any workflow step started. Do not apply the example preflight until the failure is confirmed within an executing job.";
  }
  return reason + " Apply the example only when the actual workflow step execution is independently verified in the run annotation or step record; pasted text alone is not admission.";
}

const rules = [
  {
    recipeId: "runner-context-scope",
    strong: text => /(?:unrecognized named-value|context.{0,30}not allowed|unknown context)[^\n]{0,100}['"\x60 ]runner\b/.test(text)
      || /\bcontext\s+['"\x60]?runner['"\x60]?\s+is not allowed/.test(text),
    possible: text => /\brunner\.(?:temp|os|arch|name|tool_cache)\b/.test(text) && /job[- ]level\s+env|jobs\.<[^>]+>\.env|invalid workflow|expression error/.test(text),
    strongReason: "A runner-context validation signature was found. Check the expression's location before moving it to a step.",
    possibleReason: "Runner context and a configuration-scope clue occur together. Confirm the exact workflow key."
  },
  {
    recipeId: "disk-space-preflight",
    strong: text => /\benospc\b|no space left on device|not enough (?:free |disk )?space (?:on|left)|disk quota exceeded|insufficient (?:free )?disk space/.test(text),
    possible: text => /\bdisk\b/.test(text) && /\b(?:full|capacity|free space|low space)\b/.test(text),
    strongReason: "A storage-exhaustion signature was found. Confirm the affected volume and measure its free space.",
    possibleReason: "The text mentions disk-capacity pressure. Measure the build volume before choosing a remedy."
  },
  {
    recipeId: "superseded-ci",
    strong: text => /cancel(?:l)?(?:ed|ing)[^\n]{0,180}(?:higher priority|concurrency|supersed|newer (?:run|commit))/.test(text)
      || /(?:concurrency group|pending (?:job|run))[^\n]{0,120}(?:replaced|cancelled|canceled)/.test(text),
    possible: text => /queue\s*:\s*max/.test(text) && /cancel-in-progress\s*:\s*true/.test(text)
      || /\b(?:duplicate|superseded|old|redundant)\b[^\n]{0,70}\b(?:ci|workflow|runs?)\b/.test(text),
    strongReason: "A concurrency replacement or cancellation signature was found. Check the group and whether work is safe to interrupt.",
    possibleReason: "The text suggests redundant runs or conflicting concurrency choices. Inspect each actual concurrency group."
  },
  {
    recipeId: "required-checks-skipped",
    strong: text => /waiting for status to be reported|required (?:status )?check[^\n]{0,100}(?:missing|pending|expected|not reported|not triggered)/.test(text),
    possible: text => /\brequired\b/.test(text) && /\b(?:paths-ignore|path filter|branch filter|merge_group|merge queue|skip ci)\b/.test(text),
    strongReason: "A missing required-check signature was found. Verify the expected check, commit, and triggering event.",
    possibleReason: "Required validation and a trigger/filter clue occur together. Check whether the workflow was skipped."
  },
  {
    recipeId: "api-rate-limits",
    strong: text => /\b(?:api |primary |secondary )?rate[- ]limits? (?:exceeded|reached)\b|\bexceeded (?:a |the |your )?(?:secondary |primary |api )?rate[- ]limit\b|x-ratelimit-remaining\s*[:=]\s*["']?0\b|\b(?:http|status(?: code)?)\s*[:=]?\s*429\b/.test(text),
    possible: text => /\bretry-after\s*[:=]\s*\d/.test(text) && /\b(?:github|rate|429|403)\b/.test(text),
    strongReason: "A rate-limit signature was found. Read the response headers and distinguish primary and secondary limits.",
    possibleReason: "A retry delay appears with an API-limit clue. Confirm rate limiting before retrying."
  },
  {
    recipeId: "untrusted-pr-boundary",
    strong: text => /pull_request_target[^\n]{0,150}(?:executes?|runs?|builds?)[^\n]{0,100}(?:untrusted|fork)/.test(text),
    possible: text => /\bpull_request_target\b/.test(text) && /\b(?:fork|untrusted|secret|secrets|privileged|policy|blocked)\b/.test(text),
    strongReason: "The text describes privileged-event execution of contributed code. Inspect credentials and runner isolation before changing it.",
    possibleReason: "A privileged pull-request event appears with a trust-boundary clue. Review the actual checkout and permissions."
  },
  {
    recipeId: "evidence-retention",
    strong: text => /\b(?:artifact|artifacts|logs?|workflow run|check data)\b[^\n]{0,100}\b(?:expired|retention|permanently deleted)\b/.test(text)
      || /\bexpired\b[^\n]{0,50}\b(?:artifacts?|logs?|workflow runs?)\b/.test(text),
    possible: text => /(?:artifact|logs?|run evidence)[^\n]{0,100}(?:not found|unavailable|no longer|404)/.test(text),
    strongReason: "An evidence-expiry or retention signature was found. Verify availability and preserve an accurate redacted record.",
    possibleReason: "A proof source appears unavailable. Check access and deletion as well as retention before labeling it expired."
  },
  {
    recipeId: "actions-account-capacity",
    strong: text => /\bthe\s+job\s+was\s+not\s+started\s+because\s+recent\s+account\s+payments\s+have\s+failed\s+or\s+(?:your\s+)?spending\s+limit\s+needs\s+to\s+be\s+increased\b/.test(text),
    possible: text => text.split("\n").some(line =>
      /\b(?:github actions|github-hosted(?: runners?)?)\b/.test(line)
      && /\b(?:included compute (?:usage|allowance)|included minutes|spending (?:limit|budget)|(?:actions )?budget|billing)\b/.test(line)
      && /\b(?:usage|jobs?|runs?)\s+(?:is|are|was|were)\s+(?:blocked|stopped|not started)\b/.test(line)),
    strongReason: "A hosted-job account restriction annotation was found. Check the repository owner's included usage, budgets, and billing status; this message alone does not prove a payment failed.",
    possibleReason: "An Actions usage block appears with an account-capacity clue. Confirm the limiting account setting before changing workflow code or spending."
  },
  {
    recipeId: "zero-jobs-triage",
    strong: text => /\binvalid workflow file\b|\bstartup_failure\b|(?:blocked|denied)[^\n]{0,100}(?:actions event policy|workflow event policy)|(?:actions event policy|workflow event policy)[^\n]{0,100}(?:blocked|denied)/.test(text),
    possible: text => /\b(?:zero|0|no) jobs\b|workflow[^\n]{0,60}(?:did not start|didn't start|never started|not triggered)/.test(text),
    strongReason: "A workflow-startup or policy annotation signature was found. Inspect that annotation; it does not establish a single cause.",
    possibleReason: "The text suggests jobs never started. Separate missing triggers, policy, configuration, and runner-queue states."
  }
];

export function diagnose(value) {
  const text = normalize(value);
  if (!text.trim()) return [];
  const suggestions = [];
  for (const rule of rules) {
    if (rule.strong(text)) {
      suggestions.push({ recipeId: rule.recipeId, confidence: "strong", reason: rule.recipeId === "disk-space-preflight" ? diskStageReason(text, rule.strongReason) : rule.strongReason });
    } else if (rule.possible(text)) {
      suggestions.push({ recipeId: rule.recipeId, confidence: "possible", reason: rule.recipeId === "disk-space-preflight" ? diskStageReason(text, rule.possibleReason) : rule.possibleReason });
    }
  }
  return suggestions.sort((a, b) => Number(b.confidence === "strong") - Number(a.confidence === "strong"));
}

// Best-effort redaction, NOT a guarantee that text is safe to publish.
// Keep diagnosis local; require the contributor to review public excerpts.
export function scrubSensitive(value) {
  return boundedText(value)
    .replace(/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY-----|$)/g, "[REDACTED PRIVATE KEY]")
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,255}\b/g, "[REDACTED TOKEN]")
    .replace(/\bgh[pousr]_[A-Za-z0-9]{20,255}\b/g, "[REDACTED TOKEN]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED ACCESS KEY]")
    .replace(/(\b(?:authorization|proxy-authorization)\s*:\s*)(?:bearer|basic|token)\s+[^\s,;]+/gi, "$1[REDACTED]")
    .replace(/(\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|client[_-]?secret)\b["']?\s*[:=]\s*["']?)[^"'\s,;&}]+/gi, "$1[REDACTED]")
    .replace(/(https?:\/\/)[^/\s@]+@/gi, "$1[REDACTED]@")
    .replace(/\b[A-Z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+\b/gi, "[REDACTED EMAIL]")
    .replace(/(\/(?:Users|home)\/)[^/\s]+/g, "$1[REDACTED USER]")
    .replace(/([A-Z]:\\Users\\)[^\\\s]+/gi, "$1[REDACTED USER]")
    .slice(0, MAX_DIAGNOSTIC_CHARS);
}
