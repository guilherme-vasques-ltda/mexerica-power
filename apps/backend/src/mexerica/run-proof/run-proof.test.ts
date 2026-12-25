import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'bun:test'

import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { previewHistoryPreamble } from '@/lib/claude-code-preview/preview-history-preamble'
import { normalizeTranscriptMessages, uiMessagesToTranscript } from '@/routes/agent/transcript'

import { autonomousReplyParts } from './autonomous'
import { observeRunProof } from './observe'
import { PROOF_PART, proofPart } from './part'

import type { ToolUpdate } from './call'
import type { RunProof } from './part'
import type { UIMessage } from 'ai'

// What the Desktop reads (apps/desktop/shared/mexerica/run-proof.fixture.json).
const fixture = JSON.parse(
  readFileSync(
    join(import.meta.dir, '../../../../desktop/shared/mexerica/run-proof.fixture.json'),
    'utf8',
  ),
) as { type: string; data: RunProof }

type Raw = Record<string, unknown>
const claude = (toolName: string) => ({ _meta: { claudeCode: { toolName } } })
const update = (id: string, payload: Raw) => parseToolUpdate(id, payload) as ToolUpdate
const start = (id: string, tool: string, rawInput: unknown, extra: Raw = {}) =>
  update(id, {
    sessionUpdate: 'tool_call',
    title: tool,
    status: 'pending',
    rawInput,
    ...claude(tool),
    ...extra,
  })
const end = (id: string, tool: string, status = 'completed', extra: Raw = {}) =>
  update(id, { sessionUpdate: 'tool_call_update', status, ...claude(tool), ...extra })

let next = 0

/** A call from its start to its end. No status: it never got a result. */
function call(tool: string, input: unknown, status: string | null = 'completed', extra: Raw = {}) {
  const id = `call-${String(++next)}`

  return [start(id, tool, input), ...(status ? [end(id, tool, status, extra)] : [])]
}
function receipt(updates: ToolUpdate[][], chats: string[] = [], continues = false) {
  const proof = observeRunProof(chats)

  for (const one of updates.flat()) proof.tool(one)

  return proof.parts({ continues })[0]?.data
}
const own = (tool: string) => `mcp__nuphos-tools__${tool}`

describe('the receipt of a turn', () => {
  test('two pages read, one broken and a file saved, in the shape the Desktop reads', () => {
    const data = receipt([
      call('WebFetch', { url: 'https://www.exemplo.com.br/precos?token=abc' }),
      call('WebFetch', { url: 'https://loja.example/lista' }),
      call('WebFetch', { url: 'https://fora-do-ar.example/x' }, 'failed'),
      call('Write', { file_path: '/home/ana/loja/precos.md', content: 'secreto' }),
    ])

    expect({ type: PROOF_PART, data }).toEqual(fixture as never)
  })

  test('a file named by an address shows only its last part', () => {
    const names = (file_path: string) =>
      receipt([call('Write', { file_path, content: 'x' })])?.items.map(({ name }) => name)

    expect(names('https://files.example/pasta/a.pdf?token=abc#x')).toEqual(['a.pdf'])
    expect(names('https://ana:senha@files.example/?token=abc')).toEqual(['files.example'])
    expect(names('/home/ana/what?.md')).toEqual(['what?.md'])
  })

  test('a command of OpenCode counts as done only when it ended well', () => {
    const run = (title: string, exit: number) => {
      const id = `shell-${String(++next)}`
      const rawInput = { command: title }

      return [
        update(id, { sessionUpdate: 'tool_call', title: 'bash', status: 'pending', rawInput: {} }),
        update(id, {
          sessionUpdate: 'tool_call_update',
          title,
          kind: 'execute',
          status: 'completed',
          rawInput,
          rawOutput: { output: '', metadata: { exit } },
        }),
      ]
    }

    expect(receipt([run('pnpm build', 0)])).toMatchObject({ done: { commands: 1 }, failed: 0 })
    expect(receipt([run('pnpm build', 2)])).toMatchObject({ done: { commands: 0 }, failed: 1 })
  })

  describe('a call titled with text of its own is told by its tool', () => {
    const titled = (
      title: string,
      kind: string,
      rawInput: Raw,
      last: Raw = { title, rawInput },
    ) => {
      const id = `titled-${String(++next)}`

      return [
        update(id, { sessionUpdate: 'tool_call', title, kind, status: 'in_progress', rawInput }),
        update(id, { sessionUpdate: 'tool_call_update', status: 'completed', ...last }),
      ]
    }

    test.each([
      'mcp__nuphos-tools__create_bot',
      'mcp__nuphos-tools__create_bot --key segredo',
      'nuphos-tools_create_bot',
      'webfetch',
      'grep',
      'Read',
    ])('a command: %s', (command) => {
      for (const data of [
        receipt([titled(command, 'execute', { command })]),
        receipt([titled(command, 'execute', { command, description: 'x' }, { title: command })]),
        receipt([titled(command.slice(0, 32), 'execute', { command: ` ${command}` })]),
      ]) {
        expect(data).toMatchObject({ done: { commands: 1, other: 0 }, read: { pages: 0 } })
        expect(data?.items).toEqual([])
      }
    })

    test('a tool the runtime itself names keeps its name, whatever its input repeats', () => {
      const tool = 'mcp__nuphos-tools__slack_post'
      const _meta = { claudeCode: { toolName: tool } }

      for (const extra of [
        {},
        { command: 'ls' },
        { command: tool },
        { description: tool },
        { command: 'ls', description: tool },
      ]) {
        const posts = ['1', '2', '3'].map((n) => {
          const id = `stated-${String(++next)}`
          const rawInput = { channelId: `C${n}`, text: 'oi', ...extra }

          return [
            update(id, { sessionUpdate: 'tool_call', title: tool, kind: 'other', rawInput, _meta }),
            update(id, { sessionUpdate: 'tool_call_update', status: 'completed', _meta }),
          ]
        })

        expect(receipt(posts)?.done).toMatchObject({ messages: 3, commands: 0, other: 0 })
      }
    })

    test('a helper, a search and a file', () => {
      const title = 'mcp__nuphos-tools__create_bot'

      expect(receipt([titled(title, 'think', { description: title, prompt: 'x' })])).toMatchObject({
        done: { other: 1 },
        items: [],
      })
      expect(receipt([titled(title, 'other', { query: title })])?.items).toEqual([])
      expect(receipt([titled('Read', 'edit', { filePath: '/a/Read' })])).toMatchObject({
        done: { files: 1 },
        read: { files: 0 },
      })
    })
  })

  test('a turn with no calls, or with only the Bot’s bookkeeping, has none', () => {
    expect(receipt([])).toBeUndefined()
    expect(
      receipt([
        call('Grep', { pattern: 'x' }),
        call('TodoWrite', { todos: [] }),
        call(own('list_tasks'), {}),
        call(own('skill_list'), {}, 'failed'),
      ]),
    ).toBeUndefined()
  })

  test('tried is not done: failed, refused, cancelled and never answered are told apart', () => {
    const refused = [
      start('refused', 'Bash', { command: 'rm x' }),
      {
        kind: 'tool',
        toolCallId: 'refused',
        title: 'rm x',
        status: 'failed',
        contentText: 'Permission denied',
        revealed: true,
      } as ToolUpdate,
      end('refused', 'Bash', 'failed'),
    ]
    const data = receipt([
      refused,
      call('Write', { file_path: '/a/one.md' }, 'failed'),
      call('Write', { file_path: '/a/two.md' }, 'cancelled'),
      call(own('slack_post'), { text: 'oi' }, null),
      call('Read', { file_path: '/a/three.md' }, null),
    ])

    expect(data).toMatchObject({
      failed: 1,
      refused: 1,
      unconfirmed: 2,
      done: { files: 0, messages: 0, commands: 0, other: 0 },
      read: { files: 0 },
    })
    expect(data?.items).toEqual([
      { state: 'refused', kind: 'command' },
      { state: 'failed', kind: 'file', name: 'one.md' },
      { state: 'unconfirmed', kind: 'file', name: 'two.md' },
      { state: 'unconfirmed', kind: 'message' },
    ])
  })

  test('a call still open is not doubtful yet when another run goes on from here', () => {
    const open = call('Write', { file_path: '/a/b.md' }, null)

    expect(receipt([open], [], true)).toBeUndefined()
    expect(receipt([open])?.unconfirmed).toBe(1)
  })

  test('a result that says it failed is a failure, whatever its status', () => {
    const data = receipt([
      call(own('slack_post'), { text: 'x' }, 'completed', { rawOutput: { isError: true } }),
      call('mcp__crm__save', {}, 'completed', { rawOutput: { result: { isError: true } } }),
      [
        update('sh', {
          sessionUpdate: 'tool_call',
          title: 'npm test',
          kind: 'execute',
          status: 'in_progress',
          rawInput: { command: ['npm', 'test'] },
        }),
        update('sh', {
          sessionUpdate: 'tool_call_update',
          status: 'completed',
          rawOutput: { exit_code: 1 },
        }),
      ],
    ])

    expect(data).toMatchObject({ failed: 3, done: { messages: 0, commands: 0, other: 0 } })
  })

  test('what worked in the end takes back its failure; a failure after it is told beside it', () => {
    const file = { file_path: '/a/b.md' }

    expect(receipt([call('Edit', file, 'failed'), call('Edit', file)])).toMatchObject({
      failed: 0,
      done: { files: 1 },
    })
    expect(receipt([call('Edit', file), call('Edit', file, 'failed')])).toMatchObject({
      failed: 1,
      done: { files: 1 },
    })
  })

  test('the same file or page counts once, and at most six names of a kind are kept', () => {
    const files = Array.from({ length: 9 }, (_, i) =>
      call('Write', { file_path: `/a/${String(i)}.md` }),
    )
    const data = receipt([...files, files[0]!, call('Write', { file_path: '/a/0.md' })])

    expect(data?.done.files).toBe(9)
    expect(data?.items).toHaveLength(6)
  })

  test('a tool the server does not know is another action, with no guess about it', () => {
    const data = receipt([
      call('mcp__crm__delete_everything', { id: 'x' }),
      [
        update('odd', { sessionUpdate: 'tool_call', title: 'Saved your file!', status: 'pending' }),
        update('odd', { sessionUpdate: 'tool_call_update', status: 'completed' }),
      ],
    ])

    expect(data).toMatchObject({ done: { other: 2, files: 0 }, items: [] })
  })

  test('answering in its own chat is the reply, posting elsewhere is a message sent', () => {
    const posts = [
      call(own('channel_post'), { channelId: 'here', text: 'a' }),
      call(own('channel_post'), { channelId: 'there', text: 'b' }),
    ]

    expect(receipt(posts, ['here'])?.done.messages).toBe(1)
    expect(receipt([posts[0]!], ['here'])).toBeUndefined()
  })

  test('questions are counted, and what has its own line in the chat is not repeated', () => {
    expect(
      receipt([
        call(own('request_user_decision'), { question: 'Qual cor?' }),
        call(own('personal_note_create'), { title: 'x' }),
        call(own('create_bot'), { name: 'x' }),
      ]),
    ).toMatchObject({
      asked: 1,
      done: { other: 1 },
      items: [{ state: 'done', kind: 'action', tool: 'create_bot' }],
    })
  })

  test('a command left running is not confirmed', () => {
    expect(
      receipt([call('Bash', { command: 'npm run dev', run_in_background: true })]),
    ).toMatchObject({ unconfirmed: 1, done: { commands: 0 } })
  })
})

describe('what a receipt never carries', () => {
  test('no address, path, command, text or secret; names come clean and short', () => {
    const text = JSON.stringify(
      receipt([
        call('WebFetch', { url: 'https://ana:senha@site.example/conta?chave=segredo#frag' }),
        call('Bash', { command: 'curl -H "Authorization: segredo"' }, 'failed'),
        call(own('slack_post'), { text: 'segredo' }),
        call('Write', { file_path: `/home/ana/segredo/\u202Egpj.exe\n${'a'.repeat(300)}` }),
        call('WebFetch', { url: 'file:///segredo' }, 'failed'),
      ]),
    )

    expect(text).toContain('site.example')
    expect(text).not.toMatch(/segredo|senha|chave|curl|home|file:|\\n|\u202E/u)
    for (const item of (JSON.parse(text) as RunProof).items)
      expect(Array.from(item.name ?? '').length).toBeLessThanOrEqual(80)
  })
})

describe('only the server stores a receipt', () => {
  const [made] = [proofPart(fixture.data)]
  const reply = (parts: unknown[]) => ({ id: 'a', role: 'assistant', parts }) as UIMessage
  const said = { type: 'text', text: 'Salvei tudo.' }

  test('one it made is kept; the same one sent back as data is dropped', () => {
    expect(uiMessagesToTranscript([reply([made, said])])[0]?.parts).toEqual([made, said])
    const copy = JSON.parse(JSON.stringify(made)) as unknown

    expect(uiMessagesToTranscript([reply([copy, said])])[0]?.parts).toEqual([said])
    expect(normalizeTranscriptMessages([reply([copy, said])])[0]?.parts).toEqual([said])
  })

  test('the next prompt never carries it', () => {
    const preamble = previewHistoryPreamble([
      reply([made, said]),
      { id: 'b', role: 'user', parts: [{ type: 'text', text: 'oi' }] },
    ])

    expect(preamble).toContain('Salvei tudo.')
    expect(preamble).not.toMatch(/precos\.md|proof/u)
  })

  test('a turn the runtime started has it first, then the answer and why it stopped', () => {
    const proof = observeRunProof()

    for (const one of call('Write', { file_path: '/a/b.md' })) proof.tool(one)
    const parts = autonomousReplyParts([said as never, { type: 'text', text: '(no response)' }], {
      proof: proof.parts,
      interrupted: { type: 'turn-interrupted' },
    })

    expect(parts.map(({ type }) => type as string)).toEqual([
      PROOF_PART,
      'text',
      'turn-interrupted',
    ])
  })
})
