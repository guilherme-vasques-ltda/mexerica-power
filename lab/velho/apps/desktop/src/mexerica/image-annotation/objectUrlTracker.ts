// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type ObjectUrlTracker = {
  track: (key: string, url: string) => void
  revokeKey: (key: string) => void
  revokeUrl: (url: string) => void
  revokeAll: () => void
  keys: () => string[]
}

function isBlobUrl(url: string | undefined): url is string {
  return typeof url === 'string' && url.startsWith('blob:')
}

/** Tracks `blob:` preview URLs per attachment path so they are revoked cleanly without leaks. */
export function createObjectUrlTracker(
  revoke: (url: string) => void = (url) => URL.revokeObjectURL(url),
): ObjectUrlTracker {
  const byKey = new Map<string, string>()

  const revokeUrl = (url: string) => {
    if (isBlobUrl(url)) revoke(url)
  }

  return {
    track(key, url) {
      const existing = byKey.get(key)

      if (existing && existing !== url) revokeUrl(existing)
      if (isBlobUrl(url)) byKey.set(key, url)
      else byKey.delete(key)
    },
    revokeKey(key) {
      const existing = byKey.get(key)

      if (!existing) return
      byKey.delete(key)
      revokeUrl(existing)
    },
    revokeUrl,
    revokeAll() {
      for (const url of byKey.values()) revokeUrl(url)
      byKey.clear()
    },
    keys: () => [...byKey.keys()],
  }
}
