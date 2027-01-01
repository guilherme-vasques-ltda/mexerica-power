import { describe, expect, test } from 'bun:test'

const uri = process.env.TEST_MONGODB_URI
const SCRIPT = new URL('./crash.fixture.ts', import.meta.url).pathname
const MINUTE = 60_000
const PERIOD_END = 31 * 24 * 60 * MINUTE

function sale(name: string) {
  const run = async (stage: string, offset = 0, killAfter = 0) => {
    const child = Bun.spawn(
      [process.execPath, 'run', SCRIPT, stage, String(offset), String(killAfter)],
      {
        env: {
          ...process.env,
          MONGODB_URI: uri,
          MONGODB_DB: `nuphos_test_crash_${name}`,
          REDIS_URL: '',
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    )
    const [out, problem] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])

    await child.exited
    if (child.signalCode === 'SIGKILL') return 'killed'
    if (child.exitCode !== 0) throw new Error(`${stage}: ${problem.slice(0, 1_500)}`)

    return out
  }
  const state = async () => JSON.parse((await run('state')).split('STATE ')[1]!) as object

  return { run, state }
}

/** Kills the same step twice in a row, or runs two processes at once, then lets it recover. */
async function disturbed(
  { run }: ReturnType<typeof sale>,
  stage: 'passes' | 'reclaim',
  offset: number,
  killAfter: number,
) {
  if (killAfter === 0) {
    await Promise.all([run(stage, offset), run(stage, offset)])

    return 0
  }
  const ends = [await run(stage, offset, killAfter), await run(stage, offset, killAfter)]

  return ends.filter((end) => end === 'killed').length
}

async function lifecycle(killAfter: number) {
  const one = sale(`${process.pid}_${String(killAfter)}`)
  const kills: number[] = []

  await one.run('setup')
  kills.push(await disturbed(one, 'passes', 1_000, killAfter))
  await one.run('recover', 2 * MINUTE)
  const opened = await one.state()

  await one.run('approve', 9 * MINUTE)
  await one.run('signal', 9 * MINUTE)
  kills.push(await disturbed(one, 'passes', 9 * MINUTE + 1_000, killAfter))
  await one.run('recover', 10 * MINUTE)
  const linked = await one.state()

  await one.run('renew', PERIOD_END)
  await one.run('refuse', PERIOD_END)
  await one.run('cancel', PERIOD_END)
  kills.push(await disturbed(one, 'passes', PERIOD_END + 2 * MINUTE, killAfter))
  await one.run('recover', PERIOD_END + 4 * MINUTE)
  const ended = await one.state()
  const after = PERIOD_END + 30 * MINUTE

  kills.push(await disturbed(one, 'reclaim', after, killAfter))
  await one.run('reclaim', after + MINUTE)
  const reclaimed = await one.state()

  await one.run('drop')

  return { kills, states: { opened, linked, ended, reclaimed } }
}

describe.skipIf(!uri)('a simulated sale whose process dies', () => {
  test('ends the same after SIGKILL after any saved change, twice in a row, and with two replicas', async () => {
    const steps = Array.from({ length: 12 }, (_, n) => n)
    const runs: Awaited<ReturnType<typeof lifecycle>>[] = []
    const next = async (): Promise<void> => {
      for (let n = steps.shift(); n !== undefined; n = steps.shift()) runs.push(await lifecycle(n))
    }

    await Promise.all([next(), next(), next(), next()])
    const expected = {
      opened: { phase: 'open', attached: 1, invoices: 1, held: true, orders: 1 },
      linked: { phase: 'linked', attached: 1, order: 'linked', renewal: 'active', pending: 0 },
      ended: { phase: 'linked', renewal: 'retained', pending: 0, suspended: true, review: null },
      reclaimed: { phase: 'closed', order: 'closed', held: false, reentry: true, refunded: 0 },
    }

    for (const { states } of runs) expect(states).toMatchObject(expected)
    for (const stage of [0, 1, 2, 3])
      expect(runs.filter(({ kills }) => kills[stage]! > 0).length).toBeGreaterThan(0)
  }, 300_000)
})
