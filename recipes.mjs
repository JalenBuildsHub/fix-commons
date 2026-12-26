// Public recipes contain original examples and primary-source references.
// "documented" means source-backed guidance; it is not a claim of a tested fix.
const lines = (...parts) => parts.join("\n");
const reviewed = "2026-12-14";

export const recipes = [
  {
    id: "runner-context-scope",
    title: "A runner variable stops the workflow before it starts",
    summary: "Move runner-dependent values into a step that has a runner context.",
    category: "Workflow configuration",
    tags: ["runner.temp", "env", "invalid workflow", "zero jobs"],
    symptoms: ["Unrecognized named-value: 'runner'", "Context runner is not allowed here", "Workflow validation fails before a job starts"],
    applicability: "An Actions expression references runner.temp or another runner property in a workflow key where the runner context is unavailable.",
    status: "documented",
    updatedAt: reviewed,
    explanation: "GitHub evaluates some workflow keys before assigning a runner. Its context table excludes runner from job-level env and includes it in step-level env. A variable can therefore be valid in a step and invalid at the job level.",
    steps: [
      "Read the validation annotation and locate the exact expression.",
      "Move the runner-dependent variable to each step that needs it, or read the runner's default environment variable inside that step.",
      "Validate the workflow, then run the changed commit and check that the expected jobs start."
    ],
    patch: {
      filename: ".github/workflows/ci.yml — step excerpt",
      language: "yaml",
      code: lines(
        "# Remove the runner-dependent value from jobs.<job>.env.",
        "# Add it to the step that needs the temporary directory:",
        "- name: Use a temporary directory",
        "  shell: bash",
        "  env:",
        "    TASK_TEMP: $" + "{{ runner.temp }}",
        "  run: |",
        '    mkdir -p "$TASK_TEMP/example-build"',
        '    printf "Temporary directory is ready\\n"'
      )
    },
    verification: [
      "Run actionlint against the changed workflow; use a version that supports the workflow syntax in use.",
      "Confirm that the original context error disappears on the same change.",
      "Record the commit SHA and run URL after the intended job and command succeed."
    ],
    rollback: "Revert the scoped env change if the command no longer receives its intended path; keep the failing example for diagnosis.",
    caveats: ["This excerpt uses Bash. Use the target shell's variable syntax on other runners.", "A zero-job run can also be caused by event policy or other configuration errors."],
    sources: [
      { label: "GitHub: context availability", url: "https://docs.github.com/en/actions/reference/workflows-and-actions/contexts" },
      { label: "actionlint: context checks", url: "https://github.com/rhysd/actionlint/blob/main/docs/checks.md" }
    ],
    evidence: [{ label: "Documentation reviewed", detail: "Context availability and linter behavior checked against their primary documentation on December 14, 2026." }],
    related: ["zero-jobs-triage"]
  },
  {
    id: "disk-space-preflight",
    title: "The runner runs out of disk: check when the failure happened",
    summary: "Identify whether workflow steps started; measure capacity before expensive steps only if the job can execute.",
    category: "Runner resources",
    tags: ["ENOSPC", "disk", "checkout", "Windows", "Linux", "macOS"],
    symptoms: ["No space left on device", "ENOSPC", "There is not enough space on the disk"],
    applicability: "Apply the example preflight only if workflow steps can execute and the affected volume used for checkout, temporary files, dependencies, or artifacts has insufficient free space. If runner initialization fails before any step, the example cannot execute. If the phase is unknown, inspect the run first.",
    // Optional catalog metadata; describes prerequisites, not verified evidence or permission.
    agentApplicability: {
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
    },
    status: "documented",
    updatedAt: reviewed,
    explanation: "Published runner storage is not a measurement of free space when a step starts. A preflight can fail clearly before checkout or dependency installation consumes more resources. It detects pressure; it does not reclaim disk.",
    steps: [
      "First confirm whether any workflow step started. For a pre-step runner failure, retain the runner/image, annotation and timestamp; consult provider support for hosted runners or investigate the authorized self-hosted runner. Do not add an in-job step as a remedy.",
      "For a confirmed executing job, identify the affected volume and whether the runner is hosted or self-hosted.",
      "Put a measured free-space check before checkout. Choose a threshold based on this build's observed peak use.",
      "Inspect workspace, cache, image, and artifact growth; remove only explicitly disposable job-owned files or change the runner capacity."
    ],
    patch: {
      filename: ".github/workflows/ci.yml — before checkout",
      language: "yaml",
      code: lines(
        "# Requires Python 3 on PATH. Works with Windows and Unix filesystems.",
        "# 5 GiB is an example threshold; measure your actual build requirement.",
        "- name: Check working-volume capacity",
        "  shell: python {0}",
        "  env:",
        '    MIN_FREE_GIB: "5"',
        "  run: |",
        "    import os",
        "    import shutil",
        "    from pathlib import Path",
        "    workspace = os.environ.get('GITHUB_WORKSPACE')",
        "    if not workspace:",
        "        raise SystemExit('GITHUB_WORKSPACE is unavailable')",
        "    existing = Path(workspace).resolve()",
        "    while not existing.exists():",
        "        if existing == existing.parent:",
        "            raise SystemExit('Cannot locate the workspace volume')",
        "        existing = existing.parent",
        "    free = shutil.disk_usage(existing).free",
        "    minimum = int(os.environ['MIN_FREE_GIB']) * (1024 ** 3)",
        "    if minimum < 0:",
        "        raise SystemExit('MIN_FREE_GIB must not be negative')",
        "    print(f'Available GiB: {free / (1024 ** 3):.2f}')",
        "    if free < minimum:",
        "        raise SystemExit('Insufficient free space for the configured build threshold')"
      )
    },
    verification: [
      "For a pre-step failure, verify that the runner can actually start a workflow step before considering any in-job preflight; do not claim a provider-side repair from this example.",
      "Check both a passing threshold and a deliberately too-large threshold on a disposable runner.",
      "Measure every additional mount used by checkout, caches, containers, and temporary files.",
      "Confirm that the original build completes after capacity is restored; a passing preflight alone is insufficient."
    ],
    rollback: "Remove or adjust the preflight if its measurement is wrong; preserve the reported capacity and investigate the actual build volume.",
    caveats: ["Python 3 must already be available on PATH. Validate the example on your runner; cross-platform CI execution is not claimed.", "Do not delete shared caches, toolchains, or unrelated workspaces indiscriminately.", "A 5 GiB threshold is illustrative and may be too small for your build."],
    sources: [
      { label: "GitHub: choosing a runner and published specifications", url: "https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/choose-the-runner-for-a-job" },
      { label: "Python: filesystem disk usage", url: "https://docs.python.org/3/library/shutil.html#shutil.disk_usage" }
    ],
    evidence: [{ label: "Documented pattern", detail: "The preflight is an original example. No live cross-platform execution is claimed." }],
    related: ["evidence-retention"]
  },
  {
    id: "superseded-ci",
    title: "Old CI runs keep consuming time after a new commit",
    summary: "Choose deliberate cancellation for CI and deliberate queuing for stateful work.",
    category: "Workflow scheduling",
    tags: ["concurrency", "cancel-in-progress", "queue", "duplicate runs"],
    symptoms: ["Several runs validate superseded commits", "Canceling since a higher priority waiting request exists", "A pending run was replaced in a concurrency group"],
    applicability: "Multiple runs share a concurrency group, or a CI workflow should stop validating a superseded revision.",
    status: "documented",
    updatedAt: reviewed,
    explanation: "Use a group scoped to the workflow and PR or ref for replaceable CI. GitHub now also supports queue: max, with up to 100 pending entries. It cannot be combined with cancel-in-progress: true. Select behavior based on whether interrupting work is safe.",
    steps: [
      "Separate replaceable validation from deployments, migrations, and other stateful work.",
      "Use a stable group for each workflow and PR or branch so unrelated work does not cancel.",
      "For serialized work that must wait, evaluate queue: max and its queue-capacity limit instead of cancellation."
    ],
    patch: {
      filename: ".github/workflows/ci.yml — workflow excerpt",
      language: "yaml",
      code: lines(
        "# Intended for replaceable CI, not production mutations.",
        "concurrency:",
        "  group: $" + "{{ github.workflow }}-$" + "{{ github.event.pull_request.number || github.ref }}",
        "  cancel-in-progress: true"
      )
    },
    verification: [
      "Push two revisions to the same test PR and confirm that only the newer validation remains active.",
      "Open a second PR and confirm that its run is unaffected.",
      "Verify required checks on the latest commit and inspect cleanup after cancellation."
    ],
    rollback: "Remove the concurrency block to restore independent runs; inspect any interrupted stateful work before resuming it.",
    caveats: ["Cancellation is unsuitable for work that cannot safely stop halfway.", "Setting cancel-in-progress: false preserves a running job, but the default concurrency queue can still replace an older pending job. Use unique groups for runs that must all execute, or deliberately configure queue: max within its limits.", "A concurrency group is shared within a repository and its name is case-insensitive.", "Queue order follows when work starts waiting and does not guarantee original dispatch order."],
    sources: [{ label: "GitHub: concurrency and queuing", url: "https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency" }],
    evidence: [{ label: "Documentation reviewed", detail: "Current concurrency documentation, including queue: max, checked on December 14, 2026." }],
    related: ["required-checks-skipped"]
  },
  {
    id: "required-checks-skipped",
    title: "A required check waits forever after its workflow was skipped",
    summary: "Make required validation run for the events and changes it must cover.",
    category: "Pull request checks",
    tags: ["required checks", "paths", "merge queue", "merge_group", "pending"],
    symptoms: ["Waiting for status to be reported", "A required check remains pending on a docs-only PR", "Required checks are missing for a merge group"],
    applicability: "A required check is missing because the workflow did not trigger, or merge-queue validation has no merge_group trigger.",
    status: "documented",
    updatedAt: reviewed,
    explanation: "Skipping an entire required workflow through path, branch, or commit-message filters can leave the check pending. Merge queues need their own trigger. Check the required check's exact name, source, and commit before changing workflow behavior.",
    steps: [
      "Compare the required check with the check names and source expected by the active rule.",
      "Remove top-level filters that skip required validation, or redesign validation with an explicit required result that preserves failures.",
      "Include merge_group when the repository uses a merge queue. Keep the existing real validation jobs."
    ],
    patch: {
      filename: ".github/workflows/ci.yml — trigger excerpt",
      language: "yaml",
      code: lines(
        "# Replace only the trigger section; preserve the real validation jobs.",
        "on:",
        "  pull_request:",
        "  merge_group:",
        "    types: [checks_requested]",
        "# Remove merge_group if the repository does not use a merge queue.",
        "# Do not replace required tests with an always-success placeholder."
      )
    },
    verification: [
      "Check both a source-code PR and a docs-only PR.",
      "Deliberately fail a real test and confirm that merging remains blocked.",
      "If a merge queue is used, confirm checks attach to the current merge-group commit."
    ],
    rollback: "Restore the prior trigger rules if workload is unexpectedly high, then design a required result that handles intentional skips without concealing failures.",
    caveats: ["A skipped job differs from a skipped workflow; inspect the actual status and dependency results.", "Removing filters can increase compute use.", "Missing checks may also result from a different check name, wrong source, outdated commit, or expired data."],
    sources: [
      { label: "GitHub: troubleshooting required checks", url: "https://docs.github.com/en/enterprise-cloud%40latest/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks" },
      { label: "GitHub: merge_group trigger", url: "https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows" },
      { label: "GitHub: skipping workflow runs", url: "https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs" }
    ],
    evidence: [{ label: "Documentation reviewed", detail: "Required-workflow filtering and merge-group behavior checked on December 14, 2026." }],
    related: ["zero-jobs-triage", "superseded-ci"]
  },
  {
    id: "api-rate-limits",
    title: "GitHub API requests hit a primary or secondary rate limit",
    summary: "Use response headers, a bounded retry policy, and fewer requests.",
    category: "API integration",
    tags: ["rate limit", "403", "429", "retry-after", "webhooks"],
    symptoms: ["API rate limit exceeded", "You have exceeded a secondary rate limit", "HTTP 429", "x-ratelimit-remaining: 0"],
    applicability: "The response explicitly identifies a GitHub rate limit. A 403 by itself can be a permission problem and is not sufficient evidence.",
    status: "documented",
    updatedAt: reviewed,
    explanation: "Honor Retry-After when supplied, otherwise use the primary reset time when remaining is zero. Confirmed secondary limits need at least a minute of delay followed by bounded exponential backoff. Queue requests and prefer webhooks or authenticated conditional reads.",
    steps: [
      "Record the status, relevant rate-limit headers, and error classification without storing credentials.",
      "Apply the delay to requests sharing the affected credential or installation budget.",
      "Retry only suitable requests with a capped attempt count; do not blindly replay a write whose outcome is unknown."
    ],
    patch: {
      filename: "github-retry-policy.mjs — delay helper",
      language: "javascript",
      code: lines(
        "// Call only after confirming that the response is rate limited.",
        "// This computes a delay; it does not send or retry a request.",
        "export function retryDelayMs(headers, attempt = 0, nowMs = Date.now()) {",
        '  const retryAfter = Number(headers.get("retry-after"));',
        '  if (headers.has("retry-after") && Number.isFinite(retryAfter) && retryAfter >= 0) {',
        "    return Math.ceil(retryAfter * 1000) + 1000;",
        "  }",
        '  const reset = Number(headers.get("x-ratelimit-reset"));',
        '  if (headers.get("x-ratelimit-remaining") === "0" && Number.isFinite(reset) && reset > 0) {',
        "    return Math.max(0, reset * 1000 - nowMs) + 1000;",
        "  }",
        "  return Math.min(15 * 60_000, 60_000 * (2 ** Math.max(0, Math.min(attempt, 4))));",
        "}"
      )
    },
    verification: [
      "Test Retry-After, primary reset, confirmed secondary limits, and non-rate-limit 403 responses separately.",
      "Use a fake clock to verify that retries never happen before the requested time.",
      "Ensure max attempts stops retries and duplicate write requests are not introduced."
    ],
    rollback: "Disable automatic retries and surface the classified error while preserving the request queue and last confirmed operation.",
    caveats: ["Do not continue retrying while GitHub says to wait.", "A repository permission denial needs a permission fix, not a retry loop.", "Rate-limit response headers are authoritative; exact remaining counts can vary between responses."],
    sources: [
      { label: "GitHub: REST API best practices", url: "https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api" },
      { label: "GitHub: rate-limit responses", url: "https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api" }
    ],
    evidence: [{ label: "Documented pattern", detail: "Original delay helper based on GitHub's published retry guidance; integration behavior must be tested by the adopter." }],
    related: ["zero-jobs-triage"]
  },
  {
    id: "untrusted-pr-boundary",
    title: "A contribution workflow crosses a privileged trust boundary",
    summary: "Keep untrusted pull-request execution away from privileged credentials.",
    category: "Contribution safety",
    tags: ["pull_request_target", "fork", "secrets", "permissions", "policy"],
    symptoms: ["A pull_request_target workflow checks out a fork's head", "Untrusted build code can access secrets", "A public contribution workflow is blocked by event policy"],
    applicability: "A workflow processes externally contributed code while using a base-repository event, privileged token, secrets, or persistent runner.",
    status: "documented",
    updatedAt: reviewed,
    explanation: "Contributions are executable input. Prefer pull_request for ordinary fork validation and keep permissions minimal. A safer event does not make arbitrary code harmless: inspect runner isolation and every credential it can reach.",
    steps: [
      "Trace the triggering event, checked-out revision, token permissions, secrets, caches, and runner lifetime.",
      "Use an unprivileged contribution-validation path; review any separate privileged reporting step.",
      "Check policy annotations before changing event policy. Do not resolve a block by automatically widening privileges."
    ],
    patch: {
      filename: ".github/workflows/contribution-check.yml — header excerpt",
      language: "yaml",
      code: lines(
        "# Header for ordinary fork contribution validation.",
        "name: Contribution validation",
        "on:",
        "  pull_request:",
        "permissions:",
        "  contents: read",
        "# Preserve reviewed validation jobs below this header.",
        "# Use an isolated runner and do not expose privileged secrets."
      )
    },
    verification: [
      "Run an intentionally harmless fork contribution and inspect effective permissions.",
      "Confirm no secret-bearing artifact, shared writable cache, or privileged downstream execution crosses the boundary.",
      "Verify the real contribution checks succeed without changing the repository's event policy."
    ],
    rollback: "Disable the affected workflow while restoring a reviewed trust boundary; do not fall back to executing fork code with privileged access.",
    caveats: ["The header is not a complete security review.", "As of December 2, 2026, affected public repositories block pull_request_target by default unless an applicable event policy allows it.", "Private/internal repositories and already applicable event policies have different applicability."],
    sources: [
      { label: "GitHub: securely using pull_request_target", url: "https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target" },
      { label: "GitHub: December 2, 2026 enforcement notice", url: "https://blog.github.com/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo/" },
      { label: "GitHub: secure use reference", url: "https://docs.github.com/en/actions/reference/security/secure-use" }
    ],
    evidence: [{ label: "Policy change confirmed", detail: "GitHub's December 2, 2026 notice confirms enforcement for affected public repositories. Applicability must be checked per repository.", url: "https://blog.github.com/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo/" }],
    related: ["zero-jobs-triage"]
  },
  {
    id: "evidence-retention",
    title: "The run or artifact proving a fix has expired",
    summary: "Preserve a minimal, redacted verification record before evidence disappears.",
    category: "Verification evidence",
    tags: ["artifact", "logs", "retention", "provenance", "expired"],
    symptoms: ["A former artifact link no longer resolves", "Expired workflow logs", "The original successful run cannot be inspected"],
    applicability: "A fix relies on hosted run, check, status, log, or artifact data that may be removed by retention.",
    status: "documented",
    updatedAt: reviewed,
    explanation: "Since October 1, 2026, GitHub's Actions retention setting also governs checks, workflow runs, and commit statuses. A URL alone is not durable proof. Keep the exact revision, environment, test scope, outcome, observation time, and a redacted evidence digest.",
    steps: [
      "Check whether missing evidence expired, was deleted, or is simply inaccessible with the current account.",
      "Record the tested commit, command, environment, outcome, and allowed redacted evidence before retention expires.",
      "If the proof is gone, label the verification unavailable and reproduce the test before claiming a new verified result."
    ],
    patch: {
      filename: "verification-record.example.json",
      language: "json",
      code: lines(
        "{",
        '  "schemaVersion": 1,',
        '  "status": "unverified",',
        '  "commitSha": null,',
        '  "runnerImage": null,',
        '  "testCommand": null,',
        '  "runUrl": null,',
        '  "observedAt": null,',
        '  "result": null,',
        '  "redactedEvidenceSha256": null,',
        '  "sourceAvailability": "not-recorded"',
        "}"
      )
    },
    verification: [
      "Confirm the saved record points to the exact tested revision and states the actual test scope.",
      "Check that public evidence contains no secrets, private source, or customer information.",
      "When using artifact attestations, verify the attestation; generating one alone does not prove correctness."
    ],
    rollback: "Remove any unsafe public evidence, revoke exposed credentials if needed, and replace the record with a redacted version and an explicit availability status.",
    caveats: ["A digest establishes byte identity, not that tests were correct or the code is safe.", "Attestation proves provenance, not that a proposed fix solves the reported defect.", "Do not raise retention or mirror private logs publicly without considering access and storage requirements."],
    sources: [
      { label: "GitHub: retention expanded October 1, 2026", url: "https://github.blog/changelog/2026-10-01-actions-retention-now-covers-checks-runs-and-statuses/" },
      { label: "GitHub: configuring retention", url: "https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization" },
      { label: "GitHub: artifact attestations", url: "https://docs.github.com/en/actions/concepts/security/artifact-attestations" }
    ],
    evidence: [{ label: "Policy change confirmed", detail: "The October 1, 2026 retention change is documented in GitHub's changelog.", url: "https://github.blog/changelog/2026-10-01-actions-retention-now-covers-checks-runs-and-statuses/" }],
    related: ["required-checks-skipped"]
  },
  {
    id: "actions-account-capacity",
    title: "Hosted Actions jobs are blocked by account capacity",
    summary: "Check included usage, spending controls, and billing before changing the workflow.",
    category: "Account capacity",
    tags: ["billing", "spending limit", "included compute", "job not started", "GitHub-hosted"],
    symptoms: [
      "The job was not started because recent account payments have failed or your spending limit needs to be increased.",
      "GitHub Actions usage is blocked after included compute is consumed",
      "A workflow cannot start while an applicable hard budget is exhausted"
    ],
    applicability: "A GitHub-hosted job is prevented from starting by an account usage, budget, or billing restriction. A queued job or empty jobs list alone does not establish this cause.",
    status: "documented",
    updatedAt: reviewed,
    explanation: "The annotation combines different account restrictions; it does not prove a payment failed. Eligible usage draws from the repository owner's included compute allowance, which resets each billing cycle. Additional usage can be blocked by payment eligibility or an exhausted budget that stops usage. More than one budget may apply. Inspect the owner's current usage and controls before choosing a remedy.",
    steps: [
      "Record the blocked run's exact commit, event, runner type, and generic annotation. Keep account identifiers, invoices, billing screenshots, and private run links out of public reports.",
      "Ask an authorized account owner or billing manager to review Billing and licensing for the repository owner. Check current included compute use, the billing-cycle reset, metered usage, and any explicit payment notice; do not infer payment failure from the run annotation.",
      "Review all applicable Actions product, SKU, repository, organization, and account budgets. Record which hard limit actually blocks usage; a larger allowance in another scope does not override an exhausted applicable limit.",
      "Preserve the existing spending policy. Under a $0 policy, wait for the verified allowance reset or use an already approved execution path within its established cost and trust boundaries. Local validation may continue, but it does not replace a required hosted check.",
      "After an authorized capacity or billing resolution, rerun one small required check on the exact commit. Confirm real job execution before running the remaining required validation. Avoid repeated reruns while the account remains blocked."
    ],
    patch: {
      filename: "actions-capacity-checklist.txt",
      language: "text",
      code: lines(
        "READ-ONLY ACCOUNT CAPACITY CHECK",
        "[ ] Confirm a hosted-job account restriction annotation.",
        "[ ] Identify the repository owner who supplies the Actions allowance.",
        "[ ] Review included compute, current cycle, and metered usage.",
        "[ ] Review all applicable hard budgets and their scopes.",
        "[ ] Check payment status only through authorized billing access.",
        "[ ] Preserve the approved spending cap and required checks.",
        "[ ] Choose an authorized path: allowance reset or existing capacity.",
        "[ ] Observe an actual job on the exact commit after the restriction clears.",
        "",
        "No workflow edit, spending increase, or payment diagnosis is implied.",
        "Keep private billing evidence out of public contributions."
      )
    },
    verification: [
      "An authorized owner identifies the actual limiting condition from current usage, budget, or billing evidence; the generic annotation alone is insufficient.",
      "The chosen path stays within the approved spending policy and preserves repository privacy, runner isolation, and required validation.",
      "A job starts and completes on the exact intended commit after the restriction is resolved. Record remaining failed or blocked checks separately."
    ],
    rollback: "The read-only review changes no settings. If an approved runner-routing change later fails verification, revert that scoped change and retain the original spending cap. Preserve local test results as local evidence, not a successful hosted run.",
    caveats: [
      "Do not automatically raise a budget, remove a hard spending stop, add paid runners, make a private repository public, or disable required checks to bypass the block.",
      "Self-hosted runners require approved infrastructure, maintenance, and isolation. They are not automatically cost-free or safe for untrusted pull-request code.",
      "Reducing future runs does not restore compute already consumed. Deleting artifacts can reduce future storage usage but does not erase accrued charges.",
      "API rate limits, unavailable runners, invalid workflows, and policy restrictions require different evidence and remedies."
    ],
    sources: [
      { label: "GitHub: Actions billing and included compute", url: "https://docs.github.com/en/billing/concepts/product-billing/github-actions" },
      { label: "GitHub: budget scopes and usage stops", url: "https://docs.github.com/en/billing/how-tos/set-up-budgets" },
      { label: "GitHub: viewing current product usage", url: "https://docs.github.com/en/billing/how-tos/products/view-productlicense-use" },
      { label: "GitHub: reviewing workflow billing errors", url: "https://docs.github.com/en/actions/how-tos/troubleshoot-workflows" },
      { label: "GitHub: self-hosted runner responsibilities", url: "https://docs.github.com/en/actions/concepts/runners/self-hosted-runners" }
    ],
    evidence: [{ label: "Documentation reviewed", detail: "GitHub's public billing, budget, usage, and runner documentation was reviewed on December 14, 2026. This is a generic diagnostic path, not a public account diagnosis or a verified capacity restoration." }],
    related: ["zero-jobs-triage", "superseded-ci", "untrusted-pr-boundary"]
  },
  {
    id: "zero-jobs-triage",
    title: "A workflow fails with no jobs to inspect",
    summary: "Distinguish configuration errors, account restrictions, event policy, and missing triggers.",
    category: "Workflow configuration",
    tags: ["zero jobs", "invalid workflow", "startup_failure", "event policy", "triggers"],
    symptoms: ["Invalid workflow file", "A failed run contains zero jobs", "startup_failure", "An Actions event policy blocks execution"],
    applicability: "The run did not reach normal job execution, or an expected workflow run was never created.",
    status: "documented",
    updatedAt: reviewed,
    explanation: "No job logs does not identify a root cause. Start with run annotations and the workflow revision. If no run exists, inspect triggers, disabled workflows, filters, and event conditions. A policy-blocked run needs policy evidence rather than a speculative YAML edit.",
    steps: [
      "Record the event, commit SHA, workflow path, run status, and complete annotation category.",
      "For an invalid-workflow annotation, validate the file and expression context. For a policy annotation, inspect the named policy and its applicability. For an account restriction annotation, check usage, budgets, and billing with the authorized owner.",
      "When no run exists, verify the trigger and branch, skip conditions, merge conflicts, and workflow enabled state.",
      "Apply a scoped change only after the evidence identifies the cause, then observe the intended jobs."
    ],
    patch: {
      filename: "workflow-triage.txt",
      language: "text",
      code: lines(
        "Run exists?",
        "  No: inspect event, enabled state, branch, filters, and skip instructions.",
        "  Yes, no jobs: inspect startup/configuration, account, and policy annotations.",
        "  Yes, queued jobs: inspect runner availability and concurrency.",
        "  Yes, started jobs: inspect job logs and failed steps.",
        "",
        "Record the exact commit and annotation before proposing a change.",
        "Do not use an empty jobs list as proof of a syntax error."
      )
    },
    verification: [
      "Show that the proposed change addresses the specific annotation or missing trigger.",
      "Confirm the intended jobs run for the exact changed commit.",
      "Check required validation results; a created run is not itself a successful fix."
    ],
    rollback: "Revert an unproven workflow edit and retain the original annotation so another contributor can reproduce the diagnosis.",
    caveats: ["Scheduled execution can be delayed or dropped under high load.", "A pending or queued job is different from a run with no jobs.", "The diagnostic tool matches text patterns; it cannot inspect your repository or confirm the cause."],
    sources: [
      { label: "GitHub: troubleshooting workflows", url: "https://docs.github.com/en/actions/how-tos/troubleshoot-workflows" },
      { label: "GitHub: status checks and startup failures", url: "https://docs.github.com/en/pull-requests/reference/status-checks" },
      { label: "GitHub: event policy enforcement", url: "https://blog.github.com/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo/" }
    ],
    evidence: [{ label: "Documented decision path", detail: "This triage guide deliberately leaves the cause unknown until annotations or trigger evidence identify it." }],
    related: ["runner-context-scope", "actions-account-capacity", "untrusted-pr-boundary", "required-checks-skipped"]
  }
];
