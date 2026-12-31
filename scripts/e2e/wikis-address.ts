// The temporary address of the test server (mexerica-prova-wikis-windows.yml): waits until it
// answers and keeps its name out of the public log.
import { Resolver, resolve4, resolveNs } from 'node:dns/promises'
import { isIP } from 'node:net'

import { until } from './wikis-app-open.ts'

export const hide = (server: string, text: string) =>
  text.replaceAll(new URL(server).hostname, '***')

/** Asks the zone's own name servers: the system remembers as missing a name it looked up too early. */
async function published(hostname: string) {
  const zone = hostname.split('.').slice(-2).join('.')
  const resolver = new Resolver({ timeout: 5000, tries: 1 })
  const servers = await Promise.all((await resolveNs(zone)).map((name) => resolve4(name)))

  resolver.setServers(servers.flat())
  await until('the name to be published', () => resolver.resolve4(hostname), 120_000)
}

export async function answering(server: string) {
  const { hostname } = new URL(server)

  // A network that blocks these lookups still gets its chance below.
  if (!isIP(hostname) && hostname !== 'localhost') await published(hostname).catch(() => {})
  await until(
    'the test server to answer',
    async () => (await fetch(`${server}/health/ready`)).ok,
    180_000,
  )
}
