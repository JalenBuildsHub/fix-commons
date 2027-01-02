# Contributing

Fix Commons welcomes corrections, small fixes, negative results, and independent
retests. Public issues and pull requests are the contribution record.

## Choose a route

1. Search existing issues and recipes to avoid duplicates.
2. Use **Propose a fix**, **Report a regression**, or **Add retest evidence**.
3. For a code or recipe change, fork this repository and open a pull request.
4. A maintainer checks the applicability, source, reproduction, patch, opposite
   case, and evidence before merging. A submitted proposal is not verified.

The website can prepare a draft locally. Copy the reviewed draft into the GitHub
form or attach its JSON file. Nothing is submitted until you post it on GitHub.

## Minimum evidence

- A concise symptom and minimal sanitized reproduction.
- Affected operating system, runner type, tool/runtime versions, event, and
  permissions relevant to the problem.
- The smallest patch and why it works, with an official primary-source link.
- Before/after commands and their actual outcomes, tied to an exact revision.
- A negative or counterexample and rollback instructions.
- What was not tested. A green unit test alone does not establish production use.

For a retest, identify the existing recipe ID and version/date, environment,
commit SHA, commands, observed result, and any exception. Private projects can
provide a deliberately public minimal fixture instead of their original logs.

## Protect contributors and projects

Never post tokens, secrets, customer records, private repository URLs, internal
addresses, or private logs. Review screenshots and artifacts before sharing.
Do not ask others to weaken checks, expose secrets to fork code, run privileged
pull-request jobs, or run an unknown script to reproduce a routine issue.
Use [SECURITY.md](SECURITY.md) for a sensitive vulnerability report.

## Development

Run `npm run verify` (which executes `npm run check:hygiene`, `npm test`,
`npm run build`, and `npm run check:dist`) with Node 22 or newer. Add meaningful
positive and negative diagnostic fixtures for behavior changes. Keep all
matching local; do not add tracking, external scripts, dynamic evaluation, or a
remote log API.

Recipes use the schema demonstrated in `recipes.mjs`. Keep IDs stable. Update
`updatedAt` when applicability, patches, or evidence changes. Cite public primary
sources and write your own explanation; avoid copying long documentation passages.
The source and static build must not contain any private incident receipts.

## Maintenance and attribution

Maintainers review proposals in public. Contributors retain authorship through
Git history and their linked issue/PR. Attribute borrowed code and keep its
license compatible. Contributions are provided under this repository's MIT
license. Disagreement is welcome; harassment, spam, and fabricated evidence are
not. Maintainers may close duplicates and remove exposed secrets or abuse.

