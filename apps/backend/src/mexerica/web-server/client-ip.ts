// Who the visitor is, as this server can know it. What it cannot know is left empty.
import { BlockList, isIP } from 'node:net'

import type { ClientIpSource } from '@/config/core'
import type { Visitor } from '@/mexerica/web-client-channel'

// A connection that came through Cloudflare reaches this server from one of its ranges
// (https://www.cloudflare.com/ips), or from a tunnel on this machine or its private network.
const CLOUDFLARE = new BlockList()

for (const range of [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '::1/128',
  'fc00::/7',
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
]) {
  const [address, bits] = range.split('/') as [string, string]

  CLOUDFLARE.addSubnet(address, Number(bits), address.includes(':') ? 'ipv6' : 'ipv4')
}

export function throughCloudflare(peer: string): boolean {
  const plain = peer.replace(/^::ffff:(?=\d+\.)/iu, '')

  return isIP(plain) !== 0 && CLOUDFLARE.check(plain, isIP(plain) === 6 ? 'ipv6' : 'ipv4')
}

const address = (value: string | null | undefined) => {
  const text = value?.trim() ?? ''

  return isIP(text) !== 0 ? text : ''
}

export function visitorOf(
  headers: Headers,
  peer: string | undefined,
  source: ClientIpSource,
): Visitor {
  const nowhere = { city: '', country: '' }

  if (source.kind === 'forwarded') {
    const chain = (headers.get('x-forwarded-for') ?? '')
      .split(',')
      .map((hop) => hop.trim())
      .filter(Boolean)

    return { ip: address(chain[chain.length - source.hops]), ...nowhere }
  }
  if (source.kind === 'cloudflare' && peer && throughCloudflare(peer))
    return {
      ip: address(headers.get('cf-connecting-ip')),
      // Header bytes are read as latin1; the city is UTF-8.
      city: Buffer.from(headers.get('cf-ipcity') ?? '', 'latin1').toString('utf8'),
      country: headers.get('cf-ipcountry') ?? '',
    }

  // Also `cloudflare` reached from elsewhere: that header is then the caller's own text.
  return { ip: address(peer), ...nowhere }
}
