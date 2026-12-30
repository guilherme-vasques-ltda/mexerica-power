// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The newest CLI release, fixed: GitHub's unauthenticated API is rate-limited per address, so
// a Box card's "Update to v…" must not depend on reaching it (computer-update-scenarios.ts).
import { resolve } from 'node:path'

import { mock } from 'bun:test'

const modulePath = resolve(
  import.meta.dirname,
  '../../apps/backend/src/lib/claude-code-preview/runtime-release.ts',
)
const release = await import(modulePath)
// Where `/cli/latest` reads it: a computer that updates itself asks there.
const downloadsPath = resolve(
  import.meta.dirname,
  '../../apps/backend/src/mexerica/cli-downloads.ts',
)
const downloads = await import(downloadsPath)

/** Newer than any CLI a host reports in the scenarios. */
const E2E_LATEST_CLI = '99.0.0'

mock.module(modulePath, () => ({
  ...release,
  latestCliRelease: () =>
    Promise.resolve({
      version: E2E_LATEST_CLI,
      url: `${String(release.RUNTIME_RELEASES_URL)}/tag/cli-v${E2E_LATEST_CLI}`,
      body: '',
    }),
}))
mock.module(downloadsPath, () => ({
  ...downloads,
  latestPublishedCli: () =>
    Promise.resolve({
      version: E2E_LATEST_CLI,
      url: `${String(downloads.CLI_DOWNLOADS_URL)}/v${E2E_LATEST_CLI}`,
      body: '',
    }),
}))
