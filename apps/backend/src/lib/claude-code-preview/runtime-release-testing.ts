// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Test-only: stands in for the nuphos-runtime GitHub Releases feed, so a test can say which
// release is the latest one without reaching the network.

import { OPENAB_PROVIDERS } from './runtime-provider'
import {
  latestRuntimeRelease,
  NUPHOS_RUNTIME_REPOSITORY,
  resetRuntimeReleaseCache,
  RUNTIME_RELEASES_URL,
} from './runtime-release'

const realFetch = globalThis.fetch

function feed(version: string) {
  const releasesApi = RUNTIME_RELEASES_URL.replace(
    'https://github.com/',
    'https://api.github.com/repos/',
  )
  const repository = NUPHOS_RUNTIME_REPOSITORY
  const body = OPENAB_PROVIDERS.map((provider) => `${repository}:${version}-${provider}`).join('\n')

  return (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString()

    return Promise.resolve(
      url.startsWith(`${releasesApi}?`)
        ? Response.json([{ tag_name: `runtime-v${version}`, body }])
        : new Response('', { status: 500 }),
    )
  }
}

/** The whole fleet state: a resolver that has seen nothing else, now serving `spec`. */
export async function publishRuntimeRelease({ version }: { version: string }): Promise<void> {
  resetRuntimeReleaseCache()
  globalThis.fetch = feed(version) as unknown as typeof globalThis.fetch
  await latestRuntimeRelease('claude-code')
}

export function restoreRuntimeReleases(): void {
  resetRuntimeReleaseCache()
  globalThis.fetch = realFetch
}
