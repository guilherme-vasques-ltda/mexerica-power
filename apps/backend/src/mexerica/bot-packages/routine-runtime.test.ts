import { expect, mock, test } from 'bun:test'

import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'

import { GUEST_TURN_ENV, GUEST_TURN_MARK, GUEST_TURN_SERVER } from '../guest-turn/names'

import { runPackageRoutinePrompt } from './routine-runtime'

import type { PromptTurnArgs } from '@/lib/claude-code-preview/prompt-turn-args'
import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { RestrictedTurn } from '../whatsapp/wake-turn'

type Client = Awaited<ReturnType<NonNullable<RestrictedTurn['connect']>>>
const args: PromptTurnArgs = {
  teamId: 'team',
  conversationId: 'bot',
  userId: 'owner',
  locale: 'pt-BR',
  message: 'ordinary chat context does not enter the routine',
  text: 'Prepare the fiscal summary.',
  systemPrompt: 'Read the package.',
  signal: new AbortController().signal,
  onTextDelta: () => {},
  endpoint: { provider: 'claude-code', url: 'wss://runtime.example.test', authKey: 'test-key' },
  mcpServers: [
    {
      type: 'http',
      name: 'nuphos-tools',
      url: 'https://app.example.test/secure-tools',
      headers: [{ name: 'Authorization', value: 'Bearer scoped-test' }],
    },
  ],
}
const promptParts = (name: string): OpenAbPermissionRequest => ({
  sessionId: 'fresh',
  toolCall: { toolCallId: name, title: name, name },
  options: [
    { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
    { optionId: 'deny', name: 'Deny once', kind: 'reject_once' },
  ],
})

test.each([...OPENAB_PROVIDERS.filter((id) => id !== 'claude-code'), 'mexerica-engine'] as const)(
  '%s is refused before connecting to the runtime',
  async (provider) => {
    const connect = mock(async (): Promise<Client> => {
      throw new Error('must not connect')
    })

    await expect(
      runPackageRoutinePrompt({ ...args, endpoint: { ...args.endpoint, provider } }, connect),
    ).rejects.toThrow('Claude Code atualizado')
    expect(connect).not.toHaveBeenCalled()
  },
)

test('Claude Code without the restricted profile receives no session, grant or prompt', async () => {
  const createSession = mock(async () => ({ sessionId: 'no' }))
  const prompt = mock(async () => ({ stopReason: 'end_turn' }))
  const connect = async (): Promise<Client> => ({
    initialize: async () => ({
      agentCapabilities: {
        mcpCapabilities: { http: true },
        _meta: {
          'dev.openab/permissionRelay': true,
          'dev.openab/adapterVersion': 'claude-agent-acp@1.0.0',
        },
      },
    }),
    createSession,
    prompt,
    cancel: () => {},
    closeSession: async () => ({}),
    close: () => {},
  })

  await expect(runPackageRoutinePrompt(args, connect)).rejects.toThrow('Claude Code atualizado')
  expect(createSession).not.toHaveBeenCalled()
  expect(prompt).not.toHaveBeenCalled()
})

test.each([
  ['in the cloud', args.endpoint],
  [
    'on a person’s computer',
    { url: 'nuphos-device://runtime/owner/computer?team=team', authKey: 'transport' },
  ],
])(
  'Claude Code %s mounts only the scoped MCP and denies native tools',
  async (_where, endpoint) => {
    const createSession = mock(async (..._params: Parameters<Client['createSession']>) => ({
      sessionId: 'fresh',
    }))
    const prompt: Client['prompt'] = async (_session, text, onText, _onUpdate, allow) => {
      expect(text).toContain('Prepare the fiscal summary.')
      expect(text).not.toContain('ordinary chat context')
      for (const tool of [
        'Bash',
        'Read',
        'Write',
        'WebFetch',
        'local_browser',
        'mcp__external__read',
      ])
        expect(await allow!(promptParts(tool))).toEqual({
          outcome: { outcome: 'selected', optionId: 'deny' },
        })
      expect(await allow!(promptParts(`mcp__${GUEST_TURN_SERVER}__read_bot_package`))).toEqual({
        outcome: { outcome: 'selected', optionId: 'allow' },
      })
      onText('Fictitious summary')

      return { stopReason: 'end_turn' }
    }
    const onTextDelta = mock(() => {})
    const connect = async (): Promise<Client> => ({
      initialize: async () => ({
        agentCapabilities: {
          mcpCapabilities: { http: true },
          _meta: {
            'dev.openab/permissionRelay': true,
            'dev.openab/adapterVersion': `claude-agent-acp@1.0.0+${GUEST_TURN_MARK}`,
          },
        },
      }),
      createSession,
      prompt,
      cancel: () => {},
      closeSession: async () => ({}),
      close: () => {},
    })

    expect(await runPackageRoutinePrompt({ ...args, endpoint, onTextDelta }, connect)).toEqual({
      stopReason: 'end_turn',
    })
    expect(createSession).toHaveBeenCalledTimes(1)
    expect(createSession.mock.calls[0]?.[1]).toMatchObject([{ name: GUEST_TURN_SERVER }])
    expect(createSession.mock.calls[0]?.[3]).toEqual({ env: { [GUEST_TURN_ENV]: '1' } })
    expect(onTextDelta).toHaveBeenCalledWith('Fictitious summary')
  },
)

const ended = (prompt: Client['prompt']) => async (): Promise<Client> => ({
  initialize: async () => ({
    agentCapabilities: {
      mcpCapabilities: { http: true },
      _meta: {
        'dev.openab/permissionRelay': true,
        'dev.openab/adapterVersion': `claude-agent-acp@1.0.0+${GUEST_TURN_MARK}`,
      },
    },
  }),
  createSession: async () => ({ sessionId: 'fresh' }),
  prompt,
  cancel: () => {},
  closeSession: async () => ({}),
  close: () => {},
})
const call = (status: string) => ({
  kind: 'tool' as const,
  toolCallId: 'one',
  title: 'read_bot_package',
  status,
})

test('the owner is told the result, without the notes the Agent wrote on the way', async () => {
  const tell = mock(async () => {})

  await runPackageRoutinePrompt(
    args,
    ended(async (_session, _text, onText, onUpdate) => {
      onText('I will read the package. ')
      onUpdate?.(call('in_progress'))
      onUpdate?.(call('completed'))
      onText('Two deadlines ')
      onText('this week.')

      return { stopReason: 'end_turn' }
    }),
    tell,
  )
  expect(tell).toHaveBeenCalledTimes(1)
  expect(tell).toHaveBeenCalledWith(args, 'Two deadlines this week.')
})

test('a routine that failed or said nothing posts nothing', async () => {
  const tell = mock(async () => {})

  await runPackageRoutinePrompt(
    args,
    ended(async () => ({ stopReason: 'end_turn' })),
    tell,
  )
  await expect(
    runPackageRoutinePrompt(
      args,
      ended(async (_session, _text, onText) => {
        onText('Half an answer')
        throw new Error('lost')
      }),
      tell,
    ),
  ).rejects.toThrow()
  expect(tell).not.toHaveBeenCalled()
})
