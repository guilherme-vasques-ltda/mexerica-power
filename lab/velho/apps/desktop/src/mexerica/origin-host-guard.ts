const ORIGIN_HOST = 'nuphos.ai'

/** Whether a URL points at the origin project's servers, which the app never contacts on its own. */
export function isOriginHostUrl(url: string | undefined): boolean {
  if (!url) return false
  try {
    const host = new URL(url, 'https://local.invalid').hostname.toLowerCase().replace(/\.$/u, '')

    return host === ORIGIN_HOST || host.endsWith(`.${ORIGIN_HOST}`)
  } catch {
    return false
  }
}
