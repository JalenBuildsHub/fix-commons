# What the evidence labels mean

Verification describes an observation with a scope and a date. It is not a
guarantee for every project. Community interest and verification are separate.

| State | Required evidence |
| --- | --- |
| Proposed | A contribution awaiting review; not part of the reviewed catalog. |
| Documented | Applicability and remedy checked against dated primary documentation. |
| Reproduced | A public minimal fixture demonstrates the original failure. |
| Locally verified | The same fixture passes after the patch, with the exact command, revision, environment, and opposite case recorded. |
| CI verified | A linked run on the exact commit executes the relevant check and passes; skipped, pending, neutral, and missing are distinct. |
| Observed in use | An authorized deployment or real workflow retest reports the intended result on its actual revision. |
| Regressed / stale | New contradictory evidence or an applicability change needs review. |

The initial recipes are documentation-backed unless their own evidence explicitly
says otherwise. Tests of the site's matcher and rendering are product tests, not
evidence that every suggested patch has run in production.

Evidence should contain the observation date, commit SHA, relevant environment,
command, observed result, and scope limitations. Preserve a redacted summary and
digest when useful; hosted CI logs and artifacts may expire. Do not replace
missing evidence with a success label. A passing check on an older commit does
not validate a changed patch.

Retest reports remain contributor observations until reviewed. Contradictory
evidence should be linked to the recipe and investigated. Disabling a required
check to get a green result is not a repair.

## Agent applicability

Optional `agentApplicability` metadata in the catalog describes prerequisites,
not an observation that they have been met. For disk-space preflight, an
actual run annotation or step record must independently verify workflow step
execution in the affected run, and insufficient space on the affected volume
must be verified. A pasted log, a matcher result or a self-asserted evidence
label does not establish those facts. Pre-step, missing, unknown or
conflicting evidence holds the example; no match does not establish a cause.
Meeting the prerequisites permits review of the example only, not execution
or authorization to modify a workflow.
