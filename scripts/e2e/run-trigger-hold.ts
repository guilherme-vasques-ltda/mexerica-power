// A webhook Trigger with minIntervalSeconds against a real backend, MongoDB and Redis (with the
// Sentinel the backend requires): deliveries inside the window are kept, answered 202, and fired
// once when the window ends. Before the change the second delivery got 429 and was lost.
import { runOnBareBackend } from './bare-backend.ts'
import { artifacts, freePorts, spawn, until } from './processes.ts'

import type { Json } from './bare-backend.ts'

const WINDOW_SECONDS = 8
const REDIS_SERVER = process.env.REDIS_SERVER ?? 'redis-server'
const REDIS_SENTINEL = process.env.REDIS_SENTINEL ?? 'redis-sentinel'
const [redisPort, sentinelPort] = await freePorts(2)

const startRedis = async () => {
  spawn('redis', [REDIS_SERVER, '--port', String(redisPort), '--bind', '127.0.0.1', '--save', ''])
  const sentinelConf = `${artifacts}/sentinel.conf`

  await Bun.write(
    sentinelConf,
    `port ${String(sentinelPort)}\nbind 127.0.0.1\nsentinel monitor mymaster 127.0.0.1 ${String(redisPort)} 1\n`,
  )
  spawn('sentinel', [REDIS_SENTINEL, sentinelConf])
  await until('Redis and Sentinel to answer', async () => {
    const out = await Bun.$`printf 'PING\r\n' | nc -w 1 127.0.0.1 ${redisPort}`.text()
    const sentinel =
      await Bun.$`printf 'SENTINEL get-master-addr-by-name mymaster\r\n' | nc -w 1 127.0.0.1 ${sentinelPort}`.text()

    return out.includes('PONG') && sentinel.includes(String(redisPort))
  })
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

await runOnBareBackend(
  'Trigger hold',
  async ({ apiUrl, teamId, sessionId, db, call, lines, check }) => {
    const trigger = await call('POST', '/agent/triggers', {
      teamId,
      name: 'hold check',
      triggerType: 'webhook',
      targetSessionId: sessionId,
      messageTemplate: 'Event: {{payload}}',
      minIntervalSeconds: WINDOW_SECONDS,
    })
    const hook = async (tag: string) => {
      const response = await fetch(`${apiUrl}/webhooks/${String(trigger.id)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-webhook-secret': trigger.webhookSecret },
        body: JSON.stringify({ tag }),
      })

      return { status: response.status, body: (await response.json()) as Json }
    }
    const triggers = db.collection('agent_triggers')
    const heldCount = async () =>
      ((await triggers.findOne({ name: 'hold check' })) as Json | null)?.heldDeliveries?.length ?? 0
    const first = await hook('TAG-A')

    check('the first delivery opens the window', first.status === 200, String(first.status))
    const second = await hook('TAG-B')
    const third = await hook('TAG-C')

    check(
      'a delivery inside the window is kept, not rejected with 429',
      second.status === 202 && third.status === 202,
      `${String(second.status)} and ${String(third.status)}: ${JSON.stringify(second.body)}`,
    )
    check(
      'both are held on the Trigger',
      (await heldCount()) === 2,
      `held=${String(await heldCount())}`,
    )
    const opened = Date.now()

    await sleep((WINDOW_SECONDS + 6) * 1000)
    const fired = lines().filter((line) => line.includes('webhook.held_fired'))
    const firedAt = Date.parse(JSON.parse(fired[0] ?? '{"ts":0}').ts as string)

    check('nothing is held once the window has ended', (await heldCount()) === 0)
    check('the window ends with one fire', fired.length === 1, `${String(fired.length)} fires`)
    check(
      'that fire carries both held deliveries',
      JSON.parse(fired[0] ?? '{}').deliveries === 2,
      fired[0]?.slice(0, 160),
    )
    check(
      'it fires when the window ends, not before',
      firedAt - opened >= (WINDOW_SECONDS - 1) * 1000,
      `${String(firedAt - opened)} ms after the first delivery`,
    )
    const during = await hook('TAG-D')

    check(
      'the flush opened a new window, so the next delivery is held again',
      during.status === 202,
    )
    await sleep((WINDOW_SECONDS + 6) * 1000)
    const fires = lines().filter((line) => line.includes('webhook.held_fired'))

    check(
      'a delivery held right after a flush is fired by its own job, once and unwrapped',
      fires.length === 2 && JSON.parse(fires[1] ?? '{}').deliveries === 1,
      `${String(fires.length)} fires`,
    )
    const quiet = await hook('TAG-E')

    check(
      'once a window passes with nothing held, a delivery fires at once',
      quiet.status === 200,
      String(quiet.status),
    )
  },
  async () => {
    await startRedis()

    return {
      ATLAS_REDIS_ENABLED: 'true',
      ATLAS_REDIS_SENTINELS: `127.0.0.1:${String(sentinelPort)}`,
    }
  },
)
