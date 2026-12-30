// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { desktopRequest } from './session-link.ts'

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

async function setup(returned?: (ms: number) => Promise<boolean>) {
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
  } as Parameters<typeof desktopRequest>[0])
  const wait = (fields: Record<string, unknown> = {}) =>
    request({ owner, teamId, op: 'steps-wait', work: id, ...fields })

  assert.ok(steps.start(grant, turn, id, []))

  return { ...session, grant, wait }
}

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
