# Product roadmap

## Release 0.1

- Public, searchable recipe catalog and primary-source links.
- Browser-local diagnostics with honest unknown results.
- Patch, validation, rollback, and explicit applicability for each recipe.
- Real GitHub proposal, regression, and retest contribution routes.
- Static recipe pages and machine-readable catalog.

## Next: improve through actual use

1. Review the first independent contributions and correct confusing steps.
2. Publish minimal before/after fixtures for the most frequently reported failures.
3. Add exact-environment retest evidence and visible regression/staleness history.
4. Track time to a useful match and successful retests using voluntary issue
   reports; do not infer adoption or success from page views or stars.
5. Extend to package/runtime compatibility, reusable workflow interfaces,
   branch-rule deadlocks, and cost-wasting workflow duplication when reproducible.

## Later, with an explicit permission design

- An optional GitHub App with selected-repository, least-privilege access.
- Reusable checks that open a reviewable patch, preserving branch protections.
- A proof record tied to the exact proposed and tested revision.
- Repository-specific applicability and rollback previews.

These integrations are not shipped capabilities. Before adding them, demonstrate
that users repeatedly need the workflow and define token custody, tenant
isolation, fork handling, rate limits, bounded retries, and an uninstall path.

