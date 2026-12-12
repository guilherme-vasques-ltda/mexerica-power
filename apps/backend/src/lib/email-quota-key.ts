const DOT_FREE_DOMAINS = new Set(['gmail.com', 'googlemail.com'])

/**
 * The address a send quota counts, so `a.b+x@gmail.com` and `ab@gmail.com` share one
 * count: lowercased, without a `+tag`, and without dots in a Gmail local part. Used
 * only as a counting key; the code is still sent to the address as written.
 */
export function quotaEmailKey(email: string): string {
  const lower = email.trim().toLowerCase()
  const at = lower.lastIndexOf('@')

  if (at < 1) return lower
  const domain = lower.slice(at + 1)
  const tagless = lower.slice(0, at).split('+')[0] ?? ''
  const local = DOT_FREE_DOMAINS.has(domain) ? tagless.replaceAll('.', '') : tagless

  return local ? `${local}@${domain === 'googlemail.com' ? 'gmail.com' : domain}` : lower
}
