import { describe, expect, test } from 'bun:test'

const uri = process.env.TEST_MONGODB_URI
const SCRIPT = new URL('../../../scripts/cloud-sale-crash.fixture.ts', import.meta.url).pathname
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
  await one.run('reserve')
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

async function suspendedPayment(action: 'cancel' | 'pause') {
  const one = sale(`${process.pid}_suspended_${action}`)

  await one.run('setup')
  await one.run('reserve')
  await one.run('approve', 9 * MINUTE)
  await one.run('signal', 9 * MINUTE)
  await one.run('recover', 10 * MINUTE)
  await one.run('renew', PERIOD_END)
  if (action === 'cancel') {
    await one.run('approve', PERIOD_END)
    await one.run('cancel', PERIOD_END)
  } else await one.run('pause', PERIOD_END)
  await one.run('recover', PERIOD_END + 2 * MINUTE)
  await one.run('recover', PERIOD_END + 70 * MINUTE)
  const result = await one.state()

  await one.run('drop')

  return result
}

describe.skipIf(!uri)('a simulated sale whose process dies', () => {
  test('recovers after SIGKILL immediately after the HTTP reserve commit', async () => {
    const one = sale(`${process.pid}_reserve_saved`)

    await one.run('setup')
    expect(await one.run('reserve', 0, -1)).toBe('killed')
    expect(await one.state()).toMatchObject({
      phase: 'pending',
      order: 'reserved',
      held: true,
      checkouts: 1,
      orders: 1,
      notices: 0,
    })
    await one.run('recover')
    expect(await one.state()).toMatchObject({
      phase: 'open',
      attached: 1,
      order: 'reserved',
      held: true,
      checkouts: 1,
      orders: 1,
    })
    await one.run('drop')
  }, 60_000)

  test('retries a provider-applied plan change once after SIGKILL before the state commit', async () => {
    const one = sale(`${process.pid}_billing_action_answered`)

    await one.run('setup')
    await one.run('reserve')
    await one.run('approve', 9 * MINUTE)
    await one.run('signal', 9 * MINUTE)
    await one.run('recover', 10 * MINUTE)
    expect(await one.run('billing-answer-crash', 10 * MINUTE)).toBe('killed')
    expect(await one.state()).toMatchObject({
      actionStatus: 'pending',
      providerCharges: 1,
      actionHistoryCount: 0,
      quoteConsistent: true,
    })

    await one.run('billing-recover', 10 * MINUTE)
    expect(await one.state()).toMatchObject({
      actionStatus: 'done',
      providerCharges: 1,
      providerPlanChanges: 1,
      actionHistoryCount: 1,
      quoteConsistent: true,
    })
    await one.run('drop')
  }, 120_000)

  test('a paid cancelled renewal and a paid ungranted plan are both surfaced while suspended', async () => {
    const [cancelled, paused] = await Promise.all([
      suspendedPayment('cancel'),
      suspendedPayment('pause'),
    ])

    expect(cancelled).toMatchObject({
      renewal: 'suspended',
      suspended: true,
      review: 'suspended_payment_unapplied',
    })
    expect(paused).toMatchObject({
      renewal: 'suspended',
      suspended: true,
      review: 'suspended_payment_unapplied',
    })
  }, 120_000)

  test('paying late while suspended brings the same computer back', async () => {
    const one = sale(`${process.pid}_paid_late`)

    await one.run('setup')
    await one.run('reserve')
    await one.run('approve', 9 * MINUTE)
    await one.run('signal', 9 * MINUTE)
    await one.run('recover', 10 * MINUTE)
    await one.run('renew', PERIOD_END)
    await one.run('recover', PERIOD_END + 2 * MINUTE)
    expect(await one.state()).toMatchObject({ renewal: 'suspended', suspended: true })
    await one.run('approve', PERIOD_END + 9 * MINUTE)
    await one.run('signal', PERIOD_END + 9 * MINUTE)
    await one.run('recover', PERIOD_END + 10 * MINUTE)
    expect(await one.state()).toMatchObject({
      renewal: 'active',
      suspended: false,
      review: null,
      order: 'linked',
    })
    await one.run('drop')
  }, 60_000)

  test('a resume payment for a newer offer survives SIGKILL right after it is applied', async () => {
    const resumed = async (killAfter: number) => {
      const one = sale(`${process.pid}_resumed_${String(killAfter)}`)

      await one.run('setup')
      await one.run('reserve')
      await one.run('approve', 9 * MINUTE)
      await one.run('signal', 9 * MINUTE)
      await one.run('recover', 10 * MINUTE)
      for (const action of ['renew', 'refuse', 'cancel']) await one.run(action, PERIOD_END)
      await one.run('passes', PERIOD_END + 2 * MINUTE)
      await one.run('resume', PERIOD_END + 3 * MINUTE)
      const opened = await one.state()

      await one.run('approve', PERIOD_END + 3 * MINUTE)
      await one.run('signal', PERIOD_END + 3 * MINUTE)
      const end = await one.run('passes', PERIOD_END + 3 * MINUTE, killAfter)
      const stopped = (await one.state()) as { resume: string; versions: number[]; pending: number }

      await one.run('recover', PERIOD_END + 4 * MINUTE)
      const recovered = await one.state()

      await one.run('drop')

      return { killed: end === 'killed', opened, stopped, recovered }
    }
    const runs = await Promise.all([1, 2, 3, 4, 5, 6].map(resumed))

    for (const { opened, stopped, recovered } of runs) {
      expect(opened).toMatchObject({ renewal: 'retained', resume: 'open', versions: [1, 1, 1] })
      expect(stopped.versions).toEqual(stopped.resume === 'complete' ? [2, 2, 2] : [1, 1, 1])
      expect(recovered).toMatchObject({
        renewal: 'active',
        resume: 'complete',
        versions: [2, 2, 2],
        suspended: false,
        pending: 0,
        review: null,
        order: 'linked',
        held: true,
        orders: 1,
        refunded: 0,
      })
    }
    expect(
      runs.some(
        ({ killed, stopped }) => killed && stopped.resume === 'complete' && stopped.pending > 0,
      ),
    ).toBe(true)
  }, 120_000)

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
