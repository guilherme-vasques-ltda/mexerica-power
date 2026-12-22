import { expect, test } from 'bun:test'

import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'

import { citations, provableCommand } from './proof'
import { createWorkSteps } from './steps'

import type { PlanEntryStatus } from '@/lib/claude-code-preview/plan-update'

type Raw = Record<string, unknown>

/** The shapes claude-agent-acp 0.74.0 and codex-acp 1.1.4 send, as the server parses them. */
const claude = {
  start: (id: string, command: string, more: Raw = {}) => ({
    id,
    input: { command, ...more },
    raw: {
      sessionUpdate: 'tool_call',
      title: command,
      kind: 'execute',
      status: 'pending',
      rawInput: { command, ...more },
      content: [{ type: 'terminal', terminalId: id }],
      _meta: { claudeCode: { toolName: 'Bash' }, terminal_info: { terminal_id: id } },
    },
  }),
  output: (id: string, data: string) => ({
    id,
    raw: {
      sessionUpdate: 'tool_call_update',
      _meta: { terminal_output: { terminal_id: id, data } },
    },
  }),
  end: (id: string, code = 0, status = 'completed') => ({
    id,
    raw: {
      sessionUpdate: 'tool_call_update',
      status,
      content: [{ type: 'terminal', terminalId: id }],
      _meta: {
        claudeCode: { toolName: 'Bash' },
        terminal_exit: { terminal_id: id, exit_code: code, signal: null },
      },
    },
  }),
  write: (id: string, file: string, status = 'completed', tool = 'Write') => ({
    id,
    input: { file_path: file },
    raw: {
      sessionUpdate: 'tool_call_update',
      title: `${tool} ${file}`,
      kind: tool === 'Read' ? 'read' : 'edit',
      status,
      rawInput: { file_path: file },
      _meta: { claudeCode: { toolName: tool } },
    },
  }),
}

type Event = { id: string; input?: Raw; raw: Raw }

const run = (id: string, command: string, code = 0) => [
  claude.start(id, command),
  claude.output(id, 'ok'),
  claude.end(id, code, code === 0 ? 'completed' : 'failed'),
]

/** Works through one step while `events` happen, then reports it with `status`. */
function work(content: string, events: Event[], status: PlanEntryStatus = 'completed') {
  const steps = createWorkSteps(() => 1_000)
  const inputs = new Map<string, unknown>()

  steps.report([{ content, status: 'in_progress' }])
  for (const { id, input, raw } of events) {
    if (input) inputs.set(id, input)
    steps.result(parseToolUpdate(id, { toolCallId: id, ...raw }) as never, inputs.get(id))
  }

  return steps.report([{ content, status }])[0]?.checked
}

const command = { kind: 'command', callId: 'c1', at: 1_000 }
const file = { kind: 'file', callId: 'c1', at: 1_000 }

test('a step that quotes a command is checked when that command ended with exit code 0', () => {
  expect(work('Run `pnpm test`', run('c1', 'pnpm test'))).toEqual(command as never)
  expect(work('Run `pnpm test`', run('c1', 'cd /work/app && pnpm test 2>&1'))).toEqual(
    command as never,
  )
})

test('a Codex command is checked the same way, through the shell it reports', () => {
  const events = [
    {
      id: 'c1',
      input: { command: "/bin/zsh -lc 'pnpm test'", cwd: '/work' },
      raw: {
        sessionUpdate: 'tool_call',
        title: 'pnpm test',
        kind: 'execute',
        status: 'in_progress',
        rawInput: { command: "/bin/zsh -lc 'pnpm test'", cwd: '/work' },
      },
    },
    {
      id: 'c1',
      raw: {
        sessionUpdate: 'tool_call_update',
        status: 'completed',
        rawOutput: { formatted_output: 'ok', exit_code: 0 },
        _meta: { terminal_exit: { terminal_id: 'c1', exit_code: 0, signal: null } },
      },
    },
  ]

  expect(work('Rodar `pnpm test`', events)).toEqual(command as never)
})

test('a step that names a file is checked when that file was written', () => {
  expect(work('Criar relatório.md', [claude.write('c1', '/work/docs/relatório.md')])).toEqual(
    file as never,
  )
  expect(
    work('Edit `src/a.ts`.', [claude.write('c1', '/work/src/a.ts', 'completed', 'Edit')]),
  ).toEqual(file as never)
})

test("the agent's word alone, or a step that names nothing, is never checked", () => {
  expect(work('Run `pnpm test`', [])).toBeUndefined()
  expect(work('Run the tests', run('c1', 'pnpm test'))).toBeUndefined()
  expect(work('Run `pnpm test`', run('c1', 'pnpm test'), 'in_progress')).toBeUndefined()
  expect(work('Run `pnpm test`', run('c1', 'pnpm test'), 'skipped')).toBeUndefined()
})

test('a command that failed, was cut, is another one or still runs proves nothing', () => {
  const name = 'Run `pnpm test`'

  expect(work(name, run('c1', 'pnpm test', 1))).toBeUndefined()
  // An aborted command: the adapter reports the call completed with a made-up failing code.
  expect(work(name, [claude.start('c1', 'pnpm test'), claude.end('c1', 1)])).toBeUndefined()
  expect(work(name, run('c1', 'pnpm test --help'))).toBeUndefined()
  expect(work(name, [claude.start('c1', 'pnpm test')])).toBeUndefined()
  expect(
    work(name, [claude.start('c1', 'pnpm test', { run_in_background: true }), claude.end('c1')]),
  ).toBeUndefined()
  expect(
    work(name, [
      claude.start('c1', 'pnpm test'),
      claude.output('c1', 'Command running in background with ID: b1'),
      claude.end('c1'),
    ]),
  ).toBeUndefined()
})

test('a completed call without an exit code proves no command', () => {
  const end = { id: 'c1', raw: { sessionUpdate: 'tool_call_update', status: 'completed' } }

  expect(work('Run `pnpm test`', [claude.start('c1', 'pnpm test'), end])).toBeUndefined()
})

test('a failure after the success, in the same step, takes the proof back', () => {
  const events = [...run('c1', 'pnpm test'), ...run('c2', 'pnpm test', 1)]

  expect(work('Run `pnpm test`', events)).toBeUndefined()
  expect(work('Run `pnpm test`', [...events, ...run('c3', 'pnpm test')])?.callId).toBe('c3')
})

test('a step that names several things needs proof of all of them', () => {
  const name = 'Update src/a.ts and run `pnpm test`'

  expect(work(name, run('c1', 'pnpm test'))).toBeUndefined()
  expect(work(name, [claude.write('c1', '/w/src/a.ts')])).toBeUndefined()
  expect(work(name, [claude.write('c1', '/w/src/a.ts'), ...run('c2', 'pnpm test')])).toBeDefined()
})

test('reading a file, failing to write it, or writing another one proves nothing', () => {
  const name = 'Atualizar a.ts'

  expect(work(name, [claude.write('c1', '/w/a.ts', 'completed', 'Read')])).toBeUndefined()
  expect(work(name, [claude.write('c1', '/w/a.ts', 'failed')])).toBeUndefined()
  expect(work(name, [claude.write('c1', '/w/data.ts')])).toBeUndefined()
})

test('a call that began before the step, or ended after it, is not proof of it', () => {
  const [start, output, end] = run('c1', 'pnpm test').map(({ id, raw }) =>
    parseToolUpdate(id, { toolCallId: id, ...raw }),
  ) as never[]
  const input = { command: 'pnpm test' }
  const entry = (status: PlanEntryStatus) => [{ content: 'Run `pnpm test`', status }]
  const early = createWorkSteps()

  early.report(entry('pending'))
  early.result(start!, input)
  early.report(entry('in_progress'))
  early.result(output!, input)
  early.result(end!, input)
  expect(early.report(entry('completed'))[0]?.checked).toBeUndefined()

  const late = createWorkSteps()

  late.report(entry('in_progress'))
  late.result(start!, input)
  late.report(entry('completed'))
  late.result(end!, input)
  expect(late.list()[0]?.checked).toBeUndefined()
})

test('a command whose exit code may hide a failure is not provable', () => {
  for (const line of [
    'pnpm test | tail',
    'pnpm test; true',
    'pnpm test || true',
    'pnpm test &',
    'pnpm test\ntrue',
    '! pnpm test',
  ])
    expect(provableCommand({ command: line })).toBeNull()
  expect(provableCommand({ command: 'pnpm lint && pnpm test' })).toBe('pnpm lint && pnpm test')
  expect(provableCommand({})).toBeNull()
})

test('text that was hidden or cut, or a quote left open, names nothing', () => {
  expect(citations('Usar [•••] em `a.ts`')).toEqual([])
  expect(citations(`${'x'.repeat(190)} \`pnpm test\``)).toEqual([])
  expect(citations('Run `pnpm test')).toEqual([])
  expect(citations('Conferir (src/a.ts), depois b.md.').map(({ value }) => value)).toEqual([
    'src/a.ts',
    'b.md',
  ])
})
