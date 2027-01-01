// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'

import { registry, sessionsByConversation } from './agent-chat-registry'
import { runClaudeCodePreviewPrompt } from './agent-chat-runtime'
import { agentHostAway, OpenAbConnectError } from './openab-acp-connect'
import { OpenAbConnectionLostError, OpenAbRpcError } from './openab-acp-errors'
import { classifyPreviewInterruption } from './preview-transcript'
import { OpenAbTimeoutError, RuntimeStateProbeError, turnDiagnostics } from './turn-diagnostics'

import type { TeamPreviewClient } from './team-openab-runtime'

const endpoint = {
  url: 'wss://runtime.invalid/acp',
  authKey: 'transport-fixture',
  provider: 'claude-code' as const,
}
const attachment = { openabSessionId: 'session', runtimeUrl: endpoint.url }
let stored: typeof attachment | null = attachment
const calls: string[] = []
let sendAllowed = true
let phase: string | undefined
let phaseAfterLoad: string | undefined
let loaded = false
let prompted: string | undefined
let promptError: Error | undefined
let probeError: Error | undefined
let loadError: Error | undefined
/** Thrown by the next state check only. */
let probeLost: Error | undefined
/** Thrown by the client itself, before anything is sent. */
let closedBeforePrompt: Error | undefined
/** Answered to the next prompt only: the computer no longer has the conversation. */
let handedBack: Error | undefined
const noop = () => {}
const replacement = {
  getSessionExecutionState: () => {
    throw new Error('Session is not attached to this connection')
  },
  loadSession: async () => {
    calls.push('load')
    if (loadError) {
      const error = loadError

      loadError = undefined
      throw error
    }
    loaded = true

    return { alive: true }
  },
  createSession: async () => {
    calls.push('create')
    loaded = true

    return { sessionId: 'session' }
  },
  prompt: async (_session: string, text: string, ...rest: unknown[]) => {
    expect(loaded).toBe(true)
    if (closedBeforePrompt) {
      const error = closedBeforePrompt

      closedBeforePrompt = undefined
      throw error
    }
    calls.push('prompt')
    if (handedBack) {
      const error = handedBack

      handedBack = undefined
      throw error
    }
    if (promptError) throw promptError
    prompted = [rest[6], text].filter(Boolean).join('\n\n')

    return { stopReason: 'end_turn' }
  },
  onSessionUpdate: () => noop,
  onSessionPermission: () => noop,
  onClosed: () => noop,
  onRetired: () => noop,
} as unknown as TeamPreviewClient
let acquire: ReturnType<typeof spyOn>

let retracted = false
let workLost: string | null = null

let revoked = false
let revocationUnreadable = false

useAgentDb({
  isTurnRevoked: async () => {
    if (revocationUnreadable) throw new Error('read failed')

    return revoked
  },
  getConversationPreviewAttachment: async () => stored,
  setConversationPreviewAttachment: async (_id: string, _team: string, value) => {
    stored = value
  },
  markConversationWorkLost: async (_id: string, _team: string, reason: string) => {
    workLost = reason
  },
  consumeConversationRetracted: async () => {
    const pending = retracted

    retracted = false

    return pending
  },
  markConversationRetracted: async () => {
    retracted = true
  },
  consumeConversationWorkLost: async () => {
    const pending = workLost

    workLost = null

    return pending
  },
})
useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })
useSessionExecutionState({
  probeExecutionState: async (conversation) => {
    expect(conversation.claudeCodePreview).toMatchObject(attachment)
    calls.push('observe-control')
    if (probeError) throw probeError
    if (probeLost) {
      const error = probeLost

      probeLost = undefined
      throw error
    }

    return {
      schemaVersion: 2,
      phase: loaded ? phaseAfterLoad : phase,
      actions: { send: sendAllowed },
      label: 'Running tools…',
    }
  },
})
beforeEach(() => {
  stored = attachment
  revoked = false
  revocationUnreadable = false
  retracted = false
  calls.length = 0
  loaded = false
  prompted = undefined
  promptError = undefined
  handedBack = undefined
  probeError = undefined
  loadError = undefined
  probeLost = undefined
  sendAllowed = true
  phase = undefined
  phaseAfterLoad = undefined
  workLost = null
  sessionsByConversation.set('team:conversation', {
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    openabSessionId: 'session',
    endpoint,
    client: {} as TeamPreviewClient,
    mcpServers: [],
  })
  acquire = spyOn(registry, 'acquire').mockResolvedValue(replacement)
})
afterEach(() => {
  acquire.mockRestore()
  sessionsByConversation.delete('team:conversation')
})
const run = (systemPrompt?: string, signal = new AbortController().signal) =>
  runClaudeCodePreviewPrompt({
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    message: '',
    text: 'Continue',
    turnKey: 'turn-1',
    systemPrompt,
    endpoint,
    signal,
    onTextDelta: noop,
  })

const runFresh = (beforePrompt?: () => Promise<boolean>, stopDuringHistory?: AbortController) =>
  runClaudeCodePreviewPrompt({
    teamId: 'team',
    conversationId: 'conversation',
    userId: 'user',
    locale: 'en-US',
    message: '',
    text: 'Continue',
    beforePrompt,
    freshSessionMessage: (uncertain?: boolean) => {
      stopDuringHistory?.abort()

      return `${uncertain ? 'contact was lost' : 'your background work is gone'}\n\nContinue`
    },
    endpoint,
    signal: stopDuringHistory?.signal ?? new AbortController().signal,
    onTextDelta: noop,
  })

for (const [name, lose] of [
  [
    'resuming the session',
    () => {
      loadError = new OpenAbConnectionLostError('moved')
    },
  ],
  [
    'asking for its state',
    () => {
      probeLost = new OpenAbConnectionLostError('moved')
    },
  ],
  [
    'the message was about to go',
    () => {
      closedBeforePrompt = new OpenAbConnectError('connection closed')
    },
  ],
] as const) {
  test(`a connection lost while ${name} starts the turn over once its computer is back`, async () => {
    const local = { userId: 'user', deviceId: `laptop-${name}` }
    const send = () =>
      runClaudeCodePreviewPrompt({
        teamId: 'team',
        conversationId: 'conversation',
        userId: 'user',
        locale: 'en-US',
        message: '',
        text: 'Continue',
        endpoint: { ...endpoint, local },
        signal: new AbortController().signal,
        onTextDelta: noop,
      })

    lose()
    expect(agentHostAway(await send().catch((error: unknown) => error))).toBe(true)
    expect(calls).not.toContain('prompt')

    await runtimePresenceStore().claim('user', local.deviceId, 'conn', {
      conn: 'conn',
      seenAt: Date.now(),
      status: { agents: {} },
    })
    lose()
    expect(await send()).toEqual({ stopReason: 'end_turn' })
    expect(calls.filter((call) => call === 'prompt')).toHaveLength(1)
  })
}

test('observes through control before attaching a replacement prompt socket', async () => {
  expect(await run()).toEqual({ stopReason: 'end_turn' })
  expect(calls).toEqual(['observe-control', 'load', 'prompt'])
})

test('a busy runtime is rejected without loading or prompting a replacement socket', async () => {
  sendAllowed = false
  // Another turn took the runtime after route admission: refused like admission
  // refuses, so the client keeps the message and sends it again.
  await expect(run()).rejects.toMatchObject({
    status: 409,
    code: 'runtime_not_accepting_message',
    message: 'Running tools…',
  })
  expect(calls).toEqual(['observe-control'])
})

test('a busy runtime refuses on a replica that never held the session without resuming it there (#4540)', async () => {
  // Resuming here would take the running turn's output from the replica running it.
  sessionsByConversation.delete('team:conversation')
  sendAllowed = false
  await expect(run()).rejects.toMatchObject({ code: 'runtime_not_accepting_message' })
  expect(calls).toEqual(['observe-control'])
  expect(sessionsByConversation.has('team:conversation')).toBe(false)
})

test('the runtime refusing the prompt because another turn won the race is the same refusal', async () => {
  promptError = new OpenAbRpcError('Session busy: a prompt is already in progress', -32001)
  await expect(run()).rejects.toMatchObject({ status: 409, code: 'runtime_not_accepting_message' })
})

test('re-attaches a continuation parked on a lost output connection instead of leaving it stuck', async () => {
  sendAllowed = false
  phase = 'resume_disconnected'
  // Refused like any busy runtime, so the client parks the message instead of failing the turn.
  await expect(run()).rejects.toMatchObject({
    status: 409,
    code: 'runtime_not_accepting_message',
    message: expect.stringContaining('continuing after a background task'),
  })
  expect(calls).toEqual(['observe-control', 'load', 'observe-control'])
  expect(sessionsByConversation.get('team:conversation')?.client).toBe(replacement)
})

test('a reattach that leaves the continuation parked fails the turn instead of inviting another', async () => {
  // A 409 here would have the client prompt again on its next probe, forever.
  sendAllowed = false
  phase = 'resume_disconnected'
  phaseAfterLoad = 'resume_disconnected'
  await expect(run()).rejects.toThrow('could not be reattached')
  expect(calls).toEqual(['observe-control', 'load', 'observe-control'])
})

test('a reattach that lost the inner agent reports it on the very next prompt', async () => {
  // Nothing else carries the loss forward: the background reattach happens
  // between turns, so without this the armed monitor dies unannounced.
  const session = sessionsByConversation.get('team:conversation')

  session!.innerSessionLost = true

  expect(await runFresh()).toEqual({ stopReason: 'end_turn' })
  expect(prompted).toContain('your background work is gone')
  expect(session!.innerSessionLost).toBe(false)
})

const HISTORY_GONE = new OpenAbRpcError('ACP error -32012', -32603, {
  code: -32012,
  message: 'The agent no longer has this conversation',
})

test('a prompt handed back because the computer lost the conversation goes again with its history', async () => {
  handedBack = HISTORY_GONE
  expect(await runFresh()).toEqual({ stopReason: 'end_turn' })
  expect(calls.filter((call) => call === 'prompt')).toHaveLength(2)
  expect(prompted).toContain('your background work is gone')
  expect(workLost).toBeNull()
})

test('a prompt handed back again fails instead of going round', async () => {
  promptError = HISTORY_GONE
  await expect(runFresh()).rejects.toBe(HISTORY_GONE)
  expect(calls.filter((call) => call === 'prompt')).toHaveLength(2)
})

test('an ordinary turn prompts the message itself', async () => {
  expect(await run()).toEqual({ stopReason: 'end_turn' })
  expect(prompted).toBe('Continue')
})

test('a turn stopped before its prompt is sent says the agent never received it', async () => {
  const stop = new AbortController()

  stop.abort()
  expect(await run(undefined, stop.signal)).toEqual({ stopReason: 'cancelled', unsent: true })
  expect(calls).not.toContain('prompt')
})

test('a turn the runtime refuses keeps the loss pending for the turn that lands', async () => {
  const session = sessionsByConversation.get('team:conversation')

  session!.innerSessionLost = true
  sendAllowed = false
  await expect(run()).rejects.toThrow('Running tools…')
  expect(session!.innerSessionLost).toBe(true)

  sendAllowed = true
  expect(await runFresh()).toEqual({ stopReason: 'end_turn' })
  expect(prompted).toContain('your background work is gone')
})

test('a loss recorded on another replica still reports on this one', async () => {
  // The replica that watched the runtime die is not the one the user's next
  // message lands on, and its session object never travels. Only the durable
  // mark does.
  workLost = 'session_lost'
  expect(sessionsByConversation.get('team:conversation')?.innerSessionLost).toBeUndefined()

  expect(await runFresh()).toEqual({ stopReason: 'end_turn' })
  expect(prompted).toContain('your background work is gone')
  expect(workLost).toBeNull()
})

test('lost contact is reported as lost contact, not as certain death', async () => {
  workLost = 'unreachable'

  expect(await runFresh()).toEqual({ stopReason: 'end_turn' })
  expect(prompted).toContain('contact was lost')
})

test('a refused turn leaves the durable mark for the turn that lands', async () => {
  workLost = 'session_lost'
  sendAllowed = false
  await expect(run()).rejects.toThrow('Running tools…')
  expect(workLost).toBe('session_lost')
})

// Agents keep the system prompt their session started with, so a reload could not deliver it.
test('a changed system prompt alone does not reload an attached session', async () => {
  const session = sessionsByConversation.get('team:conversation')!

  session.client = replacement
  session.contextDeliveredAt = Date.now()
  session.systemPrompt = 'old identity instructions'
  loaded = true
  expect(await run('new identity instructions')).toEqual({ stopReason: 'end_turn' })
  expect(calls).toEqual(['observe-control', 'prompt'])
})

// A connection that closes is no answer either: the replica holding the tunnel restarted (#5370).
for (const [name, error] of [
  [
    'times out',
    new OpenAbTimeoutError('OpenAB ACP _openab/session/state timed out', 'call-deadline', 3000),
  ],
  [
    'loses its connection',
    new OpenAbConnectionLostError('The computer running this agent disconnected'),
  ],
] as const) {
  test(`a state check that ${name} fails as an agent host away, which the queue waits out for its grace`, async () => {
    probeError = error
    const failure = await run().catch((cause: unknown) => cause)

    expect(agentHostAway(failure)).toBe(true)
    // Nothing reached the agent, so sending it again cannot run it twice.
    expect(calls).toEqual(['observe-control'])
  })
}

for (const [name, error, diagnostics] of [
  ['invalid snapshot', new Error('Invalid runtime execution snapshot'), { source: 'unknown' }],
  [
    'unsupported RPC',
    new OpenAbRpcError('Method not found', -32601),
    { source: 'runtime', errorCode: -32601 },
  ],
] as const) {
  test(`the ${name} probe failure reaches the transcript and diagnostics without sending a prompt`, async () => {
    probeError = error
    const failure = await run().catch((cause: unknown) => cause)

    expect(failure).toBeInstanceOf(RuntimeStateProbeError)
    expect((failure as Error).cause).toBe(error)
    expect(classifyPreviewInterruption(failure, false)).toEqual({
      reason: 'error',
      message: `Could not check the agent's state: ${error.message}`,
    })
    expect(
      await turnDiagnostics({ streamId: 'run', startedAt: 1000, error: failure, toolSteps: [] }),
    ).toMatchObject({
      ...diagnostics,
      error: error.message,
    })
    expect(calls).toEqual(['observe-control'])
  })
}

test('an agent host the probe finds away fails the turn as away, which the queue waits out', async () => {
  const { AppError } = await import('@/lib/errors')

  for (const away of [
    new AppError(409, 'runtime_offline', 'The computer running this agent is offline.'),
    new OpenAbConnectError('OpenAB ACP connection failed'),
  ]) {
    retracted = false
    calls.length = 0
    probeError = away
    expect(await run().catch((cause: unknown) => cause)).toBe(away)
    expect(calls).toEqual(['observe-control'])
  }
})

test('a probe failure is redacted before display and cancellation still takes precedence', async () => {
  probeError = new Error('Authorization: Bearer abcdefghijklmnopqrstuvwxyz')
  const failure = await run().catch((cause: unknown) => cause)

  expect(classifyPreviewInterruption(failure, false).message).not.toContain(
    'abcdefghijklmnopqrstuvwxyz',
  )
  expect(classifyPreviewInterruption(failure, true).reason).toBe('cancelled')
})

test('a disconnect before the prompt can be retried without sending twice', async () => {
  acquire.mockRejectedValueOnce(new OpenAbConnectionLostError('Disconnected'))
  await expect(run()).rejects.toMatchObject({ status: 409, code: 'runtime_offline' })
  expect(calls).not.toContain('prompt')
  await run()
  expect(calls.filter((entry) => entry === 'prompt')).toHaveLength(1)
})

for (const failure of [
  new OpenAbConnectError('connection closed'),
  new OpenAbRpcError('Session busy', -32001),
]) {
  test(`resending preserves both pending notices after ${failure.message}`, async () => {
    workLost = 'unreachable'
    retracted = true
    promptError = failure
    await expect(runFresh()).rejects.toThrow()
    promptError = undefined
    expect(await runFresh()).toEqual({ stopReason: 'end_turn' })
    expect(prompted).toContain('contact was lost')
    expect(prompted).toContain('Disregard that message')
    expect(workLost).toBeNull()
    expect(retracted).toBe(false)
  })
}

test('a turn whose sender lost the computer while it was being set up is never sent', async () => {
  revoked = true
  expect(await run()).toEqual({ stopReason: 'cancelled', unsent: true })
  expect(prompted).toBeUndefined()
})

test.each<[string, () => void]>([
  [
    'checking its state',
    () => {
      probeError = new Error('Runtime not found')
    },
  ],
  ['connecting', () => acquire.mockRejectedValueOnce(new OpenAbConnectionLostError('Gone'))],
])('a turn refused while %s after that is stopped, unsent', async (_step, fail) => {
  revoked = true
  fail()
  expect(await run()).toEqual({ stopReason: 'cancelled', unsent: true })
  expect(calls).not.toContain('prompt')
})

test('when that cannot be read, a lost connection stays one to send again', async () => {
  revocationUnreadable = true
  acquire.mockRejectedValueOnce(new OpenAbConnectionLostError('Gone'))
  await expect(run()).rejects.toMatchObject({ code: 'runtime_offline' })
})

for (const [step, lose] of [
  [
    'checking its state',
    () => {
      probeError = new OpenAbConnectionLostError('moved')
    },
  ],
  [
    'connecting to prompt it',
    () =>
      acquire
        .mockResolvedValueOnce(replacement)
        .mockRejectedValueOnce(new OpenAbConnectionLostError('moved')),
  ],
] as const) {
  test(`a new session lost while ${step} still gets the history on the resend`, async () => {
    stored = null
    retracted = true
    sessionsByConversation.delete('team:conversation')
    lose()
    expect(agentHostAway(await runFresh().catch((cause: unknown) => cause))).toBe(true)
    probeError = undefined
    expect(await runFresh()).toEqual({ stopReason: 'end_turn' })
    expect(calls.filter((call) => call === 'create')).toHaveLength(1)
    expect(prompted).toContain('your background work is gone')
    // It never saw the message taken back, so it is not told to disregard one.
    expect(prompted).not.toContain('Disregard that message')
  })
}

test('an accepted prompt losing its transport is not treated as unsent', async () => {
  workLost = 'session_lost'
  retracted = true
  promptError = new OpenAbConnectionLostError('closed', true)
  await expect(runFresh()).rejects.toBe(promptError)
  expect(agentHostAway(promptError)).toBe(false)
  expect(workLost).toBeNull()
  expect(retracted).toBe(false)
})

for (const step of ['refused', 'failed'] as const) {
  test(`a final check that ${step} before sending keeps both notices for the next turn`, async () => {
    workLost = 'unreachable'
    retracted = true
    const result = runFresh(async () => {
      if (step === 'failed') throw new Error('access check failed')

      return false
    })

    if (step === 'failed') await expect(result).rejects.toThrow('access check failed')
    else expect(await result).toMatchObject({ stopReason: 'cancelled', unsent: true })
    expect(calls).not.toContain('prompt')
    expect(await runFresh()).toEqual({ stopReason: 'end_turn' })
    expect(prompted).toContain('contact was lost')
    expect(prompted).toContain('Disregard that message')
    expect(workLost).toBeNull()
    expect(retracted).toBe(false)
  })
}

test('cancelling during history preparation keeps both notices without taking the queued message', async () => {
  workLost = 'unreachable'
  retracted = true
  const result = await runFresh(async () => {
    throw new Error('should not deliver')
  }, new AbortController())

  expect(result).toMatchObject({ stopReason: 'cancelled', unsent: true })
  expect(calls).not.toContain('prompt')
  expect(workLost).toBe('unreachable')
  expect(retracted).toBe(true)
})
