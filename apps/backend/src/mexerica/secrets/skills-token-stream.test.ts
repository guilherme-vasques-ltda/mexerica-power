// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { messageWrites } from '@/lib/agent/db/transcript-message-writes'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { redactedPromptUpdates } from '@/lib/claude-code-preview/redacted-prompt-updates'
import { mintRuntimeSkillsToken } from '@/lib/claude-code-preview/runtime-skills-token'
import { isolatedTopicAnswer } from '@/mexerica/bot-topics/restricted-answer'
import { toollessAnswer } from '@/mexerica/toolless-answer'

const PREFIX = 'nuphos-runtime-skills-v1.'
const token = mintRuntimeSkillsToken('team-1', 'user-1')
const secretPart = token.slice(PREFIX.length)

type Listener = (event: { data?: string }) => void
type Chunk = { kind?: 'agent_message_chunk' | 'agent_thought_chunk'; text: string }

class RuntimeSocket {
  readonly protocol: string
  readyState = 0
  private readonly listeners = new Map<string, Listener[]>()

  constructor(
    protocols: string[],
    private readonly answer: (request: { id: number; method: string }) => object[],
  ) {
    this.protocol = protocols.at(-1) ?? ''
    queueMicrotask(() => {
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  removeEventListener() {}

  close() {
    this.emit('close', {})
  }

  send(data: string) {
    const frames = this.answer(JSON.parse(data) as { id: number; method: string })

    queueMicrotask(() => {
      for (const frame of frames) this.emit('message', { data: JSON.stringify(frame) })
    })
  }

  private emit(type: string, event: { data?: string }) {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}

const update = (value: object) => ({
  jsonrpc: '2.0',
  method: 'session/update',
  params: { sessionId: 's1', update: value },
})

/** A runtime that answers every prompt with `updates`, on the real client. */
function connect(updates: object[], mark = '') {
  return OpenAbAcpClient.connect({
    url: 'ws://openab/acp',
    authKey: 'key',
    socketFactory: (_url, protocols) =>
      new RuntimeSocket(protocols, ({ id, method }) => {
        const results: Record<string, object> = {
          initialize: {
            agentCapabilities: {
              mcpCapabilities: { http: true },
              _meta: {
                'dev.openab/permissionRelay': true,
                'dev.openab/sessionAuthority': 2,
                'dev.openab/adapterVersion': `claude-agent-acp@0.74.0+${mark}`,
              },
            },
          },
          'session/new': { sessionId: 's1' },
          'session/prompt': { stopReason: 'end_turn' },
        }

        return [
          ...(method === 'session/prompt' ? updates.map(update) : []),
          { jsonrpc: '2.0', id, result: results[method] ?? {} },
        ]
      }) as never,
  })
}

const chunks = (parts: Chunk[]) =>
  parts.map(({ kind = 'agent_message_chunk', text }) => ({
    sessionUpdate: kind,
    content: { type: 'text', text },
  }))

const pieces = (text: string, size: number) =>
  text.match(new RegExp(`[^]{1,${String(size)}}`, 'gu')) ?? []

/** What a person sees of `updates`, through the client and the prompt's own filter. */
async function live(updates: object[]) {
  const client = await connect(updates)
  const seen = { text: '', thought: '', tools: '' }
  const filtered = redactedPromptUpdates(
    (text) => {
      seen.text += text
    },
    (change) => {
      if (change.kind === 'thought') seen.thought += change.text
      else seen.tools += JSON.stringify(change)
    },
  )

  await client.prompt('s1', 'hi', filtered.onTextDelta, filtered.onAgentUpdate)
  filtered.flush()
  client.close()

  return seen
}

async function stored(text: string) {
  const writes = await messageWrites(
    {
      sessionId: 'conv-1',
      userId: 'u1',
      teamId: 't1',
      firstMessage: '',
      messages: [{ id: 'm1', role: 'assistant', parts: [{ type: 'text', text }] }],
    } as Parameters<typeof messageWrites>[0],
    { attribution: new Map(), runtimeToolParts: [], storedAt: new Map(), now: new Date(0) },
  )

  return JSON.stringify(writes)
}

describe('a runtime skills token written by the agent', () => {
  test('is masked whole at every piece size, live and stored', async () => {
    for (const size of [1, 2, 3, 4, 8, 20, 60, 400]) {
      for (const [before, after] of [
        ['token: ', ' fim'],
        ['', ''],
        ['linha\n', '\nfim'],
        ['"', '" fim'],
        ['S=', '\tfim'],
      ] as const) {
        const seen = await live(
          chunks(pieces(before + token + after, size).map((text) => ({ text }))),
        )

        expect(seen.text).toBe(`${before}[redacted]${after}`)
        expect(await stored(seen.text)).toContain('[redacted]')
      }
    }
  })

  test('is masked whole wherever one cut falls', async () => {
    for (let at = 1; at < token.length; at++) {
      const seen = await live(
        chunks([{ text: `a ${token.slice(0, at)}` }, { text: `${token.slice(at)} b` }]),
      )

      expect(seen.text).toBe('a [redacted] b')
    }
  })

  test('is masked in thoughts, and across the tools between two pieces', async () => {
    const kind = 'agent_thought_chunk' as const
    const cut = PREFIX.length + 10
    const seen = await live([
      ...chunks([{ kind, text: `a ${token.slice(0, cut)}` }, { text: `a ${token.slice(0, cut)}` }]),
      { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Bash', rawInput: { c: token } },
      ...chunks([{ kind, text: `${token.slice(cut)} b` }, { text: `${token.slice(cut)} b` }]),
    ])

    expect(seen.text).toBe('a [redacted] b')
    expect(seen.thought).toBe('a [redacted] b')
    expect(seen.tools).toContain('[redacted]')
    expect(JSON.stringify(seen)).not.toContain(secretPart.slice(0, 8))
  })

  test('is masked when the turn ends in the middle of it', async () => {
    for (const end of [PREFIX.length + 1, token.length - 1]) {
      const seen = await live(
        chunks(pieces(`a ${token.slice(0, end)}`, 7).map((text) => ({ text }))),
      )

      expect(seen.text).toBe('a [redacted]')
    }
  })

  test('is masked at the end of the turn when its first letter was already sent', async () => {
    const seen = await live(chunks([{ text: 'n-n' }, { text: token.slice(1) }]))

    expect(seen.text).toBe('n-n[redacted]')
  })

  test('is masked at the start of a run too long to be held', async () => {
    const run = `${token}${'.x'.repeat(3_000)}`
    const seen = await live(chunks(pieces(run, 50).map((text) => ({ text }))))

    expect(seen.text).toStartWith('[redacted]')
    expect(seen.text).not.toContain(secretPart.slice(-20))
  })

  test('is masked right after a word, and twice in the same text', async () => {
    const seen = await live(
      chunks(pieces(`chave${token} e ${token}\nfim`, 5).map((text) => ({ text }))),
    )

    expect(seen.text).toBe('chave[redacted] e [redacted]\nfim')
  })

  test('leaves ordinary text about it as written, with nothing held once a space follows', async () => {
    const text = 'O nuphos-runtime-skills-v1 e nup, nuphos: "nuphos-runtime" fim'

    for (const size of [1, 3, 9]) {
      const seen = await live(chunks(pieces(text, size).map((piece) => ({ text: piece }))))

      expect(seen.text).toBe(text)
    }
  })
})

test('a conversation token glued to a letter is masked at the end of the turn', async () => {
  const signed = await mintPreviewMcpToken({
    userId: 'u1',
    sessionId: 's1',
    teamId: 't1',
    apiOrigin: 'https://backend.test',
  })
  const seen = await live(chunks(pieces(`Bearer%20${signed}`, 9).map((text) => ({ text }))))

  expect(seen.text).toBe('Bearer%20[redacted]')
})

describe('prompts that do not go through the chat runtime', () => {
  const endpoint = {
    provider: 'claude-code' as const,
    url: 'wss://runtime.invalid/acp',
    authKey: 'fixture',
  }

  test('a checked answer from a session with no tools masks it', async () => {
    for (const size of [1, 4, 20, 400]) {
      const answer = await toollessAnswer(
        {
          now: () => new Date(),
          completeViaGateway: async () => null,
          resolveRuntime: async () => ({ endpoint, provider: 'claude-code' }),
          connect: () =>
            connect(
              chunks(pieces(`a ${token}`, size).map((piece) => ({ text: piece }))),
              'mexerica-toolless-turn.1',
            ),
        },
        { teamId: 't1', userId: 'u1' } as never,
        { system: 's', prompt: 'p', parse: (text) => ({ text }) },
        () => 10_000,
      )

      expect(answer.text).toBe('a [redacted]')
    }
  })

  test('a private answer between chats masks it', async () => {
    for (const size of [1, 4, 20, 400]) {
      const answer = await isolatedTopicAnswer(
        { endpoint, text: 'pergunta', signal: new AbortController().signal } as never,
        () =>
          connect(
            chunks(pieces(`a ${token}`, size).map((piece) => ({ text: piece }))),
            'mexerica-toolless-turn.1',
          ),
      )

      expect(answer).toBe('a [redacted]')
    }
  })
})
