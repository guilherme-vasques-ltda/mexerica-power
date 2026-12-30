import { expect, mock, test } from 'bun:test'

import { createReadyRoutine } from './create'

import type { CreateTriggerInput, SerializedTrigger } from '@/lib/agent/trigger-service/shared'

const owner = { userId: 'owner', teamId: 'team' }
const body = {
  calendarRoutine: 'resumo-da-semana',
  name: 'Weekly cash summary',
  messageTemplate: 'Review the weekly cash flow.',
  targetSessionId: 'private',
  cronExpression: '0 8 * * 1',
  timeZone: 'America/Sao_Paulo',
  dedupeKey: 'calendar:3c081e4b-d2a6-4ac5-a54c-527fd851caf2',
}

test('only the reviewed fields reach ordinary creation, forced paused and scoped to the destination', async () => {
  const createTrigger = mock(
    (input: CreateTriggerInput) =>
      Promise.resolve({ id: 'routine', ...input }) as Promise<SerializedTrigger>,
  )
  const liveOwnerReadsAlone = mock(async () => true)
  const deps = { createTrigger, liveOwnerReadsAlone }
  const unreviewed = {
    enabled: true,
    triggerType: 'composio',
    composio: { event: 'event' },
    scheduledGate: { kind: 'reads' },
    credentialMode: 'selected',
    executionCredentialAccess: { privateDataAllowed: true },
  }

  const made = await createReadyRoutine({ ...body, ...unreviewed }, owner, deps)
  const retry = await createReadyRoutine(body, owner, deps)

  expect(made).toEqual(retry)
  expect(liveOwnerReadsAlone).toHaveBeenCalledWith(owner.userId, owner.teamId, 'private')
  expect(createTrigger).toHaveBeenCalledWith(
    {
      name: body.name,
      messageTemplate: body.messageTemplate,
      targetSessionId: body.targetSessionId,
      cronExpression: body.cronExpression,
      timeZone: body.timeZone,
      triggerType: 'cron',
      enabled: false,
      dedupeKey: `calendar-routine:owner:resumo-da-semana:${body.dedupeKey}`,
    },
    { ...owner, source: 'user', sourceContext: { sessionId: 'private' } },
  )
})

test('turns from Agents and inaccessible conversations cannot create a routine', async () => {
  const createTrigger = mock(async () => {
    throw new Error('Creation should not run')
  })
  const liveOwnerReadsAlone = mock(async () => false)
  const deps = { createTrigger, liveOwnerReadsAlone }

  await expect(createReadyRoutine(body, { ...owner, agentCaller: true }, deps)).rejects.toThrow(
    'Only a person',
  )
  expect(liveOwnerReadsAlone).not.toHaveBeenCalled()
  await expect(createReadyRoutine(body, owner, deps)).rejects.toThrow('only you can read')
  expect(createTrigger).not.toHaveBeenCalled()
})
