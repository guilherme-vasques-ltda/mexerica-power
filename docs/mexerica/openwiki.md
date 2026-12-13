# Maintaining the code wiki

Start at [Quickstart](../../openwiki/quickstart.md). Update the affected pages
in the same pull request as a behavior change. This is developer documentation,
not a deployment log or a list of private settings.

## Review an update

1. Compare the source revision recorded in `openwiki/.last-update.json` with
   the current `main`, excluding `openwiki/`. Check new files and removed
   features as well as the paths already cited. A passing hash check cannot
   discover a feature that has never had a page.
2. Run OpenWiki's incremental update in a disposable checkout with the
   repository's existing wiki. Review the proposed text, examples, diagrams,
   claims and indexes against the changed code and tests. Keep technical
   identifiers intact. Do not import upstream service addresses, sensitive data
   or unpublished operational details.
3. Keep generated changes scoped to `openwiki/`. Do not ship generated changes
   to agent instructions or workflows. When using the OpenWiki 0.9 library,
   resolve the reviewed evidence with `RepositoryEvidenceResolver`, synchronize
   sources, then write claims with `ClaimsStore` and update the page manifest.
   Never refresh a digest to silence an unreviewed discrepancy.
4. From the repository root run `node scripts/mexerica/openwiki.mjs` and
   `node --test scripts/openwiki.test.mjs`. The first checks local Markdown
   navigation, page coverage, the manifest, source lists and evidence hashes.
   The second tests the checker on a fixture, including failure cases.
   Run OpenWiki's claims preflight as well when regenerating.

The post-merge review compares the latest source with the last reviewed
revision and proposes any missing updates in a documentation pull request.
It must skip wiki-only pushes, reuse an open update rather than racing it,
and leave publication to the normal review process. If a run fails, repeat
the comparison from the last successful checkpoint, not just the last commit.
