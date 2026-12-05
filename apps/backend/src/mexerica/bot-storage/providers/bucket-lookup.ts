import dns from 'node:dns'
import net from 'node:net'

import { isBlockedAddress, privateHostReason } from '@/lib/net/safe-outbound'

import type { LookupAddress } from 'node:dns'
import type { LookupFunction } from 'node:net'

type Resolve = (hostname: string) => Promise<LookupAddress[]>

const systemResolve: Resolve = async (hostname) =>
  await dns.promises.lookup(hostname, { all: true, verbatim: true })

function refused(hostname: string): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error(`Host ${hostname} is not allowed for a bucket`)

  error.code = 'EACCES'

  return error
}

/**
 * The lookup of a person's bucket. Unlike the server's shared outbound policy, it has no switch:
 * a name that is local or resolves to any private, loopback or reserved address is refused.
 */
export function bucketLookup(resolve: Resolve = systemResolve): LookupFunction {
  return (hostname, options, callback) => {
    void (async () => {
      const host = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname
      let addresses: LookupAddress[]

      try {
        if (privateHostReason(new URL(`http://${host}/`))) throw refused(hostname)
        addresses = net.isIP(hostname)
          ? [{ address: hostname, family: net.isIP(hostname) }]
          : await resolve(hostname)
        if (addresses.length === 0 || addresses.some((entry) => isBlockedAddress(entry.address)))
          throw refused(hostname)
      } catch (error) {
        const failure = error as NodeJS.ErrnoException

        failure.code ??= 'EACCES'
        callback(failure, '', 0)

        return
      }
      const target = addresses.find((entry) => entry.family === 4) ?? addresses[0]!

      if (options.all) callback(null, [target])
      else callback(null, target.address, target.family)
    })()
  }
}
