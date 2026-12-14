# Deploying Fix Commons

Canonical site: https://fixes.nymrel.com/  
Source: https://github.com/JalenBuildsHub/fix-commons

## Release checks

1. Review the exact source diff. Keep private incidents and credentials out of
   the source and build. Check community contributions as untrusted input.
2. Run `npm test` and `npm run build`. GitHub's Verify workflow repeats these
   checks on Node 22 and 24 with read-only permissions and no deployment secret.
3. Record the accepted source commit. Build with
   `FIX_COMMONS_SOURCE_REVISION=<full-commit-sha> npm run build` on a POSIX shell,
   or set that environment variable in the equivalent supported shell.
4. Upload only `dist/` to static hosting. `release.json` records the claimed
   source revision and public file digests. Independently verify the source
   snapshot against that immutable commit; setting the environment variable
   alone does not prove provenance. The build contains no user data.
5. Verify the canonical URL, recipe detail, local diagnostic, unknown input,
   contribution draft, small screen, and ordinary errors. Read back the deployed
   `release.json`; an upload response alone is not user acceptance.

## Current hosting

Cloudflare Workers Static Assets provides the public site. Use the authenticated
Cloudflare deployment connection or the supported Cloudflare CLI. The asset
manifest must include every file in the release. Preserve MIME types, especially
`.mjs` as `text/javascript`. Pass `dist/_headers` as the asset configuration's
`_headers` contents when using direct API upload; do not assume the API parses
that file automatically. Use `404-page` handling and no application Worker logic.

Do not add a paid plan, a server-side diagnostic, a database, or analytics as a
side effect of deployment. Cloudflare's documentation says static asset requests
are free; dynamic Worker execution has separate pricing.

References:
- https://developers.cloudflare.com/workers/static-assets/direct-upload/
- https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/

## Rollback

Record the prior deployment/version ID before replacing an existing release.
Restore that version with the provider's supported deployment operation, then
verify the canonical URL and source revision. For the first release there is no
prior application version; retain the reviewed source and build digests, and
disable the new route if the initial publication must be withdrawn.

The source CI does not auto-deploy. A merged community change must still pass
the release checks and be published by an authorized maintainer.

