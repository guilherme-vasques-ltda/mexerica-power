import { describe, expect, test } from 'bun:test'

import { classifyPreviewInterruption } from '@/lib/claude-code-preview/preview-transcript'

import { PLAN_FIRST_ENV, PLAN_FIRST_MARK, assertPlanLockArmed, planFirstEnv } from './runtime'

const plan = { stage: 'planning', version: 1 } as const
const on = { [PLAN_FIRST_ENV]: '1' }
const says = (version: string) => () =>
  Promise.resolve({ agentCapabilities: { _meta: { 'dev.openab/adapterVersion': version } } })
const current = says(`codex-acp@1.1.4+${PLAN_FIRST_MARK}`)

describe('a request that waits for its plan starts only with the lock on', () => {
  test('on a runtime that has it', async () => {
    await assertPlanLockArmed(plan, 'codex', on, current)
  })

  test.each([
    ['an older app', 'codex', on, says('codex-acp@1.1.4')],
    ['a session opened without it', 'codex', {}, current],
    ['an AI that has none', 'grok', on, current],
  ])('never on %s', async (_what, provider, env, initialize) => {
    await expect(assertPlanLockArmed(plan, provider, env, initialize)).rejects.toMatchObject({
      code: 'plan_first_unavailable',
    })
  })

  test('and the conversation says why it did not start', async () => {
    const error = await assertPlanLockArmed(plan, 'codex', {}, current).catch((e: unknown) => e)

    expect(classifyPreviewInterruption(error, false).message).toContain('Update Mexerica on it')
  })

  test('any other request is not asked for it', async () => {
    await assertPlanLockArmed(undefined, 'grok', {}, says('grok@acp-shim'))
    await assertPlanLockArmed({ stage: 'approved', version: 1 }, 'codex', {}, says('old'))
  })

  test('the session is told until the approval', async () => {
    expect(await planFirstEnv('s', () => Promise.resolve(plan))).toEqual(on)
    expect(
      await planFirstEnv('s', () => Promise.resolve({ stage: 'approved', version: 1 })),
    ).toEqual({})
  })
})

test('a computer whose Pi holds changes may start with the plan, an older one may not', async () => {
  await assertPlanLockArmed(plan, 'pi', on, says(`pi-acp@0.0.34+${PLAN_FIRST_MARK}`))
  await expect(assertPlanLockArmed(plan, 'pi', on, says('pi-acp@0.0.34'))).rejects.toMatchObject({
    code: 'plan_first_unavailable',
  })
})
