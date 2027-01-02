# Nymrel Fix Commons

Reusable fixes for the GitHub problems that interrupt real work.

**Public platform:** https://fixes.nymrel.com/  
**Contribute:** https://github.com/JalenBuildsHub/fix-commons/issues/new/choose

Search the recipe library, paste an error for a browser-local match, inspect
the explanation and patch, and check how to validate or roll back a change.
Contributors can propose fixes, report regressions, and add independent retest
evidence through Issues and pull requests.

## What is available

- A searchable, filterable library of GitHub and Actions repair recipes.
- Deterministic local diagnosis: error text stays in the browser, with no model
  call, API token, telemetry, or repository connection.
- Copyable snippets, applicability limits, checks, rollback guidance, dated
  primary sources, and explicit evidence status for every recipe.
- Reviewable contribution drafts, structured issue forms, and a PR template.
- Static pages for every recipe, a JSON catalog, a sitemap, and `llms.txt`.
- A local CLI using the same diagnostic rules as the website.

The initial catalog is documentation-backed. Passing a diagnostic fixture
verifies that the matcher recognizes a fixture; it does not prove that a patch
fixed a contributor's repository. We display those claims separately.

This is an independent Nymrel project, not a GitHub product or affiliation.

## Run

Node 22 or newer builds and serves the site. The test suite also requires Python
3 on PATH to execute the disk-preflight example's passing and failing cases.
There are no production package dependencies.

```sh
npm run verify
npm start
```

`npm run verify` runs the full local check sequence:

- `npm run check:hygiene` — scans tracked source files for local user paths,
  credentials, private infrastructure hostnames, unapproved emails, and
  forbidden files, and audits GitHub Actions workflows for least-privilege
  read-only permissions, SHA-pinned actions, and `persist-credentials: false`.
- `npm test` — runs the deterministic diagnostic, CLI, catalog, agent
  applicability, hygiene, and static-build test suites.
- `npm run build` — generates deterministic static assets into `dist/`.
- `npm run check:dist` — verifies every built file's SHA-256 digest and size
  against `dist/release.json`, checks strict CSP security headers in
  `dist/_headers`, validates `sitemap.xml` targets, and re-runs the zero-leak
  scan on the built output.

Automated hygiene checks catch common leak patterns without echoing matched
sensitive text; they supplement, and never replace, human review before
publishing.

Open http://127.0.0.1:4173/. The development server serves only built public files.

To diagnose a local file without uploading it:

```sh
node bin/diagnose.mjs path/to/error.txt
```

Or pipe a sanitized error to `node bin/diagnose.mjs`. Results contain recipe
references, not the original input. Exit codes: 0 for matches, 2 for no match,
and 1 for invalid input or a read error. The input limit is 64 KiB.

## Agent consumers

Use `/catalog.json` (catalog schema version 1) and the local CLI together;
match results are symptom hints, including a strong match, not admission to
apply a patch. A no-match result (CLI exit 2) leaves the cause unknown: hold
rather than choose a remedy by default. An invalid input (exit 1) is not proof
of no match.

The disk-space recipe adds the optional `agentApplicability` contract (version
1). It is descriptive metadata, not a runtime verifier, credential, evidence
receipt or authorization. An agent should require the executing-job phase to
be independently verified for the affected run by an actual run annotation
or step record and verify insufficient free space on the affected volume.
Pasted text, including assertions of verification, never satisfies those
prerequisites by itself. Pre-step, missing, unknown, conflicting or no-match
evidence means hold. Even when all prerequisites are met, the next decision
is only to review the example under separate authorization; it is not consent
to change a workflow or execute anything. Unrecognized contract versions
must not be treated as admission. Recipes without this optional metadata
retain their existing written applicability limits and are not automatically
authorized.

## Contribute a useful fix

Start with [CONTRIBUTING.md](CONTRIBUTING.md). A useful contribution identifies
the environment, reproduces the failure, explains a small change, demonstrates
the corrected behavior, and supplies a rollback. Include a failing or opposite
case so the rule does not diagnose unrelated problems.

Opening an issue does not publish a recipe or mark a patch verified. A
maintainer reviews the source, checks the evidence, and merges an accepted
change. Stars and reactions are community interest, not validation.

## Architecture and privacy

The site is static. `recipes.mjs` contains reviewed content; `diagnose.mjs`
contains bounded pattern matching. The build emits public files to `dist/`.
Cloudflare Workers Static Assets serves these files; there is no application
database or log-upload endpoint. GitHub handles public contribution identity,
history, and moderation.

See [PRIVACY.md](PRIVACY.md), [VERIFICATION.md](VERIFICATION.md), and
[DEPLOYMENT.md](DEPLOYMENT.md). Hosting providers still process ordinary web
request metadata under their policies. Do not paste credentials into public
issues. The site never automatically posts pasted input to GitHub.

## Scope and next steps

The first release handles common workflow/configuration failures. It does not
install a GitHub App, auto-edit repositories, rerun workflows, or merge fixes.
Read [ROADMAP.md](ROADMAP.md) for the measured path to repository integrations.

Code and original recipes are MIT licensed. Linked documentation retains its
own terms. Nymrel's private operating records are not part of this repository.

