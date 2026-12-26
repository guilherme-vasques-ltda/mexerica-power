// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { secondLook } from './second-look.ts'

import type { QuickRunResult } from './quick-runner-types.ts'

const refusal: QuickRunResult = {
  handled: true,
  ok: false,
  intent: 'scroll',
  error: 'quick_protected_app',
}
const done: QuickRunResult = { handled: true, ok: true, intent: 'scroll' }

const page = { windowId: 1, appPid: 7, identity: 'page-a' }

async function ask(
  answers: QuickRunResult[],
  bundleId = 'com.apple.Safari',
  appName = 'Safari',
  after: typeof page | null = page,
) {
  let runs = 0
  let looks = 0
  const core = {
    driver: {
      surface: () => {
        const front = looks++ ? after : page

        return front && { ...front, bundleId, appName }
      },
    },
  }
  const result = await secondLook(
    core as unknown as Parameters<typeof secondLook>[0],
    async () => answers[Math.min(runs++, answers.length - 1)]!,
    1,
  )

  return { result, runs }
}

test('a browser that did not name its page at first is asked once more, and only once', async () => {
  assert.deepEqual(await ask([refusal, done]), { result: done, runs: 2 })
  assert.deepEqual(await ask([refusal]), { result: refusal, runs: 2 })
})

test('a protected app, a command that worked and any other failure are not tried again', async () => {
  const stale: QuickRunResult = { ...refusal, error: 'quick_stale_target' }

  assert.equal((await ask([refusal, done], 'com.apple.TextEdit', 'TextEdit')).runs, 1)
  assert.equal((await ask([done])).runs, 1)
  assert.equal((await ask([stale, done])).runs, 1)
  assert.equal((await ask([{ handled: false }, done])).runs, 1)
})

test('another window, another tab or none in front by then ends it with nothing sent', async () => {
  for (const after of [{ ...page, windowId: 2 }, { ...page, identity: 'page-b' }, null])
    assert.deepEqual(await ask([refusal, done], undefined, undefined, after), {
      result: refusal,
      runs: 1,
    })
})
