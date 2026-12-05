import type { RuntimeRelease } from '@/lib/claude-code-preview/runtime-release'

/** Where the Mexerica CLI releases are published: `latest` names the newest, `v<version>/` holds its files. */
export const CLI_DOWNLOADS_URL = 'https://download.mexerica.app/cli'

const STABLE_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u

let cached: { expires: number; result: Promise<RuntimeRelease | null> } | undefined

/** Test-only: the cache outlives a stubbed `fetch`. */
export function resetCliDownloadsCache(): void {
  cached = undefined
}

async function readLatest(): Promise<RuntimeRelease | null> {
  const response = await fetch(`${CLI_DOWNLOADS_URL}/latest`, {
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  })

  if (!response.ok) return null
  const version = (await response.text()).trim()

  if (!STABLE_VERSION.test(version)) return null

  return { version, url: `${CLI_DOWNLOADS_URL}/v${version}`, body: '' }
}

/** The newest published CLI release, read from the download site; null when it cannot be read. */
export function latestPublishedCli(): Promise<RuntimeRelease | null> {
  if (!cached || cached.expires <= Date.now()) {
    const entry = {
      expires: Date.now() + 5 * 60_000,
      result: readLatest().catch(() => null),
    }

    // A failed read is retried after a minute rather than served for five.
    void entry.result.then((release) => {
      if (!release) entry.expires = Math.min(entry.expires, Date.now() + 60_000)
    })
    cached = entry
  }

  return cached.result
}
