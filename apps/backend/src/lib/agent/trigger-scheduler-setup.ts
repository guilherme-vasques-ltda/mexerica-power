import { config } from '@/config'

export const AGENT_TRIGGER_QUEUE = 'atlas-agent-triggers'

/** Jobs one server runs at once. An automation holds its slot for its whole turn (up to 45
 *  minutes), so with few slots a Task report or a pull request event waits behind it. It is also
 *  how many automations due together can start agents, perhaps all on one computer. */
export const TRIGGER_WORKER_CONCURRENCY = 10

/**
 * How many servers may die on one job before it is given up (MEP-2656). BullMQ's default is one, so
 * a second death lost the job whatever its attempts. Each delivers under an id of its own, so a
 * repeated one is the same message; the limit still ends a job that is what kills the server.
 */
export const maxServerDeaths = () => (config.mexericaOwedWakes.enabled ? 5 : 1)

export function buildBullMQConnection() {
  // Mirror lib/redis.ts buildOptions() and fail loudly when Redis is enabled
  // but sentinels are missing, so the misconfiguration shows up at startup
  // instead of silently disabling cron triggers.
  if (config.redis.sentinels.length === 0) {
    throw new Error('ATLAS_REDIS_SENTINELS must list at least one host:port')
  }
  const sentinels = config.redis.sentinels.map((entry) => {
    const [host, portStr] = entry.split(':')

    if (!host) throw new Error(`Invalid ATLAS_REDIS_SENTINELS entry: ${entry}`)

    return { host, port: portStr ? Number(portStr) : 26379 }
  })
  const natMap: Record<string, { host: string; port: number }> = {}

  for (const entry of config.redis.natMap) {
    const [from, to, ...extra] = entry.split('=')

    if (!from || !to || extra.length > 0) {
      throw new Error(`Invalid ATLAS_REDIS_NAT_MAP entry: ${entry}`)
    }
    const [fromHost, fromPortStr] = from.split(':')

    if (!fromHost || !fromPortStr) {
      throw new Error(`Invalid ATLAS_REDIS_NAT_MAP source: ${from}`)
    }
    const fromPort = Number(fromPortStr)

    if (!Number.isInteger(fromPort) || fromPort < 1 || fromPort > 65535) {
      throw new Error(`Invalid ATLAS_REDIS_NAT_MAP source port: ${from}`)
    }
    const [toHost, toPortStr] = to.split(':')

    if (!toHost || !toPortStr) throw new Error(`Invalid ATLAS_REDIS_NAT_MAP target: ${to}`)
    const toPort = Number(toPortStr)

    if (!Number.isInteger(toPort) || toPort < 1 || toPort > 65535) {
      throw new Error(`Invalid ATLAS_REDIS_NAT_MAP target port: ${to}`)
    }
    natMap[`${fromHost}:${String(fromPort)}`] = { host: toHost, port: toPort }
  }

  return {
    sentinels,
    name: config.redis.masterName,
    password: config.redis.password,
    sentinelPassword: config.redis.password,
    db: config.redis.db,
    ...(Object.keys(natMap).length > 0 ? { natMap } : {}),
  }
}
