// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { desktopRequest } from './session-link.ts'
import { readWorkSteps } from './work-step.ts'

const id = 'work'
const turn = 'turn'
const teamId = 'team'
const scoped = { turnId: turn }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

async function setup(returned?: (ms: number) => Promise<boolean>, start = true) {
  const session = await fakeSession(fakeMac())
  const { controller, owner, steps } = session
  const grant = controller.grant()

  assert.ok(grant)
  const request = desktopRequest({
    runtime: { controller },
    binding: () => ({ ...owner, teamId }),
    current: () => true,
    steps,
    returned,
    cloudConsent: () => false,
    browserAllowed: () => false,
  } as unknown as Parameters<typeof desktopRequest>[0])
  const wait = (fields: Record<string, unknown> = {}) =>
    request({ owner, teamId, op: 'steps-wait', work: id, ...fields })
  const begin = (fields: Record<string, unknown>) =>
    request({
      owner,
      teamId,
      op: 'steps',
      grant,
      turnId: turn,
      work: id,
      asked: 10,
      steps: [],
      ...fields,
    })
  const stop = (fields: Record<string, unknown>) =>
    request({ owner, teamId, op: 'steps-stop', ...fields })

  if (start) assert.ok(steps.start(grant, turn, id, [], 10))

  return { ...session, grant, wait, stop, begin }
}

const statusOf = (answer: unknown) => (answer as { status?: string } | null)?.status

test('wait supports both request shapes for current work', async () => {
  const { wait, work, controller, grant } = await setup()

  assert.ok(await wait())
  work.pause()
  assert.ok(await wait(scoped))
  assert.equal(work.paused(), true)
  assert.equal(await work.resume(), true)
  assert.notEqual(controller.grant()?.generation, grant.generation)
  assert.ok(await wait(scoped))
})

test('wait checks a supplied request context', async () => {
  const { wait } = await setup()

  for (const turnId of ['other-turn', '', null, undefined]) {
    assert.equal((await wait({ turnId })) === null, true)
  }
})

test('wait ignores work that is no longer current at entry', async () => {
  const { wait, steps } = await setup()

  steps.drop({ turnId: turn })
  assert.equal((await wait()) === null, true)
  assert.equal((await wait(scoped)) === null, true)
})

for (const [change, shape, fields] of [
  ['drop', 'original', {}],
  ['drop', 'current', scoped],
  ['replace', 'current', scoped],
] as const) {
  test(`wait checks the ${shape} request again after ${change}`, { timeout: 5000 }, async () => {
    const waiting = deferred<void>()
    const resume = deferred<boolean>()
    let checks = 0
    const { wait, steps, grant } = await setup(async () => {
      if (++checks !== 2) return true
      waiting.resolve()

      return resume.promise
    })
    const answer = wait(fields)

    await waiting.promise
    if (change === 'drop') steps.drop({ turnId: turn })
    else assert.ok(steps.start(grant, 'next-turn', 'next-work', []))
    resume.resolve(true)

    assert.equal((await answer) === null, true)
  })
}

for (const [shape, fields] of [
  ['original', {}],
  ['current', scoped],
] as const) {
  test(`a correction leaves finished work available to the ${shape} request`, async () => {
    const { wait, stop } = await setup()

    assert.equal(statusOf(await wait(fields)), 'done')
    assert.equal(await stop({ at: 20 }), true)
    assert.equal(statusOf(await wait(fields)), 'done')
    assert.equal((await wait({ turnId: 'other-turn' })) === null, true)
    assert.equal(await stop({ at: 30, turnId: turn }), true)
    assert.equal(await stop({ at: 40 }), true)
    assert.equal((await wait(fields)) === null, true)
  })

  test(`a correction received first leaves interrupted work available to the ${shape} request`, async () => {
    const { wait, stop, steps, grant } = await setup(undefined, false)

    assert.equal(await stop({ at: 20 }), true)
    assert.ok(steps.start(grant, turn, id, [], 10))
    assert.equal(statusOf(await wait(fields)), 'stopped')
    assert.equal(await stop({ at: 30, turnId: turn }), true)
    assert.equal((await wait(fields)) === null, true)
  })

  test(
    `a correction while the ${shape} request waits returns the interrupted status`,
    { timeout: 5000 },
    async () => {
      const entered = deferred<void>()
      const { wait, stop, work, steps, grant } = await setup(async () => {
        entered.resolve()

        return true
      }, false)

      work.pause()
      assert.ok(
        steps.start(grant, turn, id, readWorkSteps([{ action: 'open_app', app: 'Notes' }])!, 10),
      )
      const answer = wait(fields)

      await entered.promise
      await new Promise<void>((resolve) => setImmediate(resolve))
      assert.equal(steps.current()?.status, 'paused')
      assert.equal(await stop({ at: 20 }), true)
      assert.equal(statusOf(await answer), 'stopped')
    },
  )

  test(
    `a subsequent stop closes work while the ${shape} request waits`,
    { timeout: 5000 },
    async () => {
      const waiting = deferred<void>()
      const resume = deferred<boolean>()
      let checks = 0
      const { wait, stop } = await setup(async () => {
        if (++checks !== 2) return true
        waiting.resolve()

        return resume.promise
      })
      const answer = wait(fields)

      await waiting.promise
      assert.equal(await stop({ at: 20 }), true)
      assert.equal(await stop({ at: 30, turnId: turn }), true)
      resume.resolve(true)

      assert.equal((await answer) === null, true)
    },
  )
}

test('new steps are answered when they are over only for a server that asks for it', async () => {
  const first = async (wait?: number, returned?: () => Promise<boolean>) => {
    const { begin, steps } = await setup(returned, false)
    const answer = statusOf(await begin({ ...(wait !== undefined && { wait }) }))

    await steps.wait(id, 5000)

    return answer
  }
  let asked = 0

  assert.equal(await first(), 'running')
  assert.equal(await first(1), 'done')
  // They started before the connection was lost: that is never told as a refusal.
  assert.equal(await first(1, async () => ++asked === 1), 'running')
})
