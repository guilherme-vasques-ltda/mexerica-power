// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { secondLook } from './second-look.ts'

import type { CaptureAdmission, Surface } from './safety-gate.ts'

const page: Surface = {
  windowId: 1,
  appPid: 7,
  identity: 'page-a',
  bundleId: 'com.apple.Safari',
  appName: 'Safari',
  category: 'ordinary',
  focused: true,
  windowTitle: 'Page',
  pages: ['https://a.example/'],
}
const refusal: CaptureAdmission = { kind: 'policy_denied', status: 403 }
const done: CaptureAdmission = { kind: 'allowed', surface: page }

async function ask(
  answers: CaptureAdmission[],
  bundleId = 'com.apple.Safari',
  appName = 'Safari',
  after: typeof page | null = page,
) {
  let runs = 0
  let looks = 0
  const result = await secondLook(
    () => {
      const front = looks++ ? after : page

      return front && { ...front, bundleId, appName }
    },
    () => answers[Math.min(runs++, answers.length - 1)]!,
    1,
  )

  return { result, runs }
}

test('a browser that did not name its page at first is asked once more, and only once', async () => {
  assert.deepEqual(await ask([refusal, done]), { result: done, runs: 2 })
  assert.deepEqual(await ask([refusal]), { result: refusal, runs: 2 })
})

test('a protected app, a command that worked and any other failure are not tried again', async () => {
  const busy: CaptureAdmission = { kind: 'busy_human', status: 409 }

  assert.equal((await ask([refusal, done], 'com.apple.TextEdit', 'TextEdit')).runs, 1)
  assert.equal((await ask([done])).runs, 1)
  assert.equal((await ask([busy, done])).runs, 1)
  assert.equal((await ask([{ kind: 'allowed', surface: { ...page, windowId: 2 } }, done])).runs, 1)
})

test('another window, another tab or none in front by then ends it with nothing sent', async () => {
  for (const after of [
    { ...page, windowId: 2 },
    { ...page, identity: 'page-b' },
    { ...page, pages: ['https://b.example/'] },
    null,
  ])
    assert.deepEqual(await ask([refusal, done], undefined, undefined, after), {
      result: refusal,
      runs: 1,
    })
})
