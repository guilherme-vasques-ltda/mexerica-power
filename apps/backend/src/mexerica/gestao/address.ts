// Ties something of the management area to the network address it began at, without keeping the
// address: the stored hash is salted by a secret only the caller holds, so the row alone cannot
// say which address it was.
import { createHash } from 'node:crypto'

/** An IPv6 network rotates the last half of a computer's address by itself, so only the first counts. */
function networkOf(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip.toLowerCase()
  const [head = '', tail = ''] = ip.toLowerCase().split('::')
  const before = head ? head.split(':') : []
  const after = tail ? tail.split(':') : []
  const zeros = ip.includes('::') ? Math.max(0, 8 - before.length - after.length) : 0
  const groups = [...before, ...Array.from({ length: zeros }, () => '0'), ...after]

  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')
}

export const addressHash = (secret: string, clientIp: string | undefined) =>
  createHash('sha256')
    .update(`${secret}:${networkOf(clientIp ?? '')}`)
    .digest('hex')
