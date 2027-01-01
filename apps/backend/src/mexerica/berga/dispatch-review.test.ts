import { expect, test } from 'bun:test'

import { delegationRevision } from './dispatch-review'

test('the reviewed revision changes with the recipient, instructions, access, deadline or dependencies', () => {
  const step = { botId: 'a', title: 'Review', prompt: 'Check', dependsOn: [0] }
  const bot = {
    sessionId: 'a',
    title: 'Agent',
    instructions: 'Original',
    agentRuntime: undefined,
    credentialAccess: undefined,
  }
  const deps = [{ botId: 'b', title: 'Draft' }]
  const revision = delegationRevision(step, bot, 'Friday', deps)

  expect(delegationRevision(step, bot, 'Friday', deps)).toBe(revision)
  expect(delegationRevision({ ...step, prompt: 'Changed' }, bot, 'Friday', deps)).not.toBe(revision)
  expect(delegationRevision(step, { ...bot, sessionId: 'other' }, 'Friday', deps)).not.toBe(
    revision,
  )
  expect(delegationRevision(step, { ...bot, instructions: 'Changed' }, 'Friday', deps)).not.toBe(
    revision,
  )
  expect(delegationRevision(step, bot, 'Monday', deps)).not.toBe(revision)
  expect(delegationRevision(step, bot, 'Friday', [{ ...deps[0]!, title: 'Changed' }])).not.toBe(
    revision,
  )
})

test('a reviewed step rejects a changed recipient or route before launch', async () => {
  const { assertReviewed, reviewedStep } = await import('./dispatch-review')
  const step = {
    index: 0,
    botId: 'a',
    title: 'Review',
    prompt: 'Check',
    dependsOn: [],
    sessionId: 'job',
    key: 'key',
    status: 'starting',
  } satisfies import('./dispatch-store').StoredStep
  const doc = { steps: [step] } as unknown as import('./dispatch-store').BergaRequestDoc
  const bot = {
    sessionId: 'a',
    title: 'Agent',
    instructions: 'Original',
  } as import('@/lib/agent/db').AgentConversation
  const route = { runtimeId: 'machine', reason: 'Selected' }
  const { stamp } = await reviewedStep(doc, step, bot, route)
  const reviewed = { ...step, reviewStamp: stamp }

  await assertReviewed(doc, reviewed, bot, route)
  await expect(
    assertReviewed(doc, reviewed, { ...bot, instructions: 'Changed' }, route),
  ).rejects.toThrow('changed')
  await expect(
    assertReviewed(doc, reviewed, bot, { ...route, runtimeId: 'other' }),
  ).rejects.toThrow('changed')
})
