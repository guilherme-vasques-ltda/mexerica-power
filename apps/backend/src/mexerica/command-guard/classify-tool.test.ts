import { describe, expect, test } from 'bun:test'

import { classifyToolCall } from './classify'
import { guardToolCall } from './guard'

const stops = (verdict: { catastrophic: boolean }) => expect(verdict.catastrophic).toBe(true)
const passes = (verdict: { catastrophic: boolean }) => expect(verdict.catastrophic).toBe(false)

describe('a native shell tool', () => {
  test('a temporary folder by variable needs a shell that no earlier call changed', () => {
    const command = 'rm -rf "$TMPDIR/cache"'

    passes(classifyToolCall('local_exec', { command }))
    passes(classifyToolCall(null, { command }, { name: 'Bash' }))
    stops(classifyToolCall(null, { command }, { name: 'terminal', kind: 'execute' }))
    stops(classifyToolCall(null, { command }, { kind: 'execute' }))
    stops(classifyToolCall(null, { command, env: { TMPDIR: '/srv' } }, { name: 'Bash' }))
  })

  test('reads the command under the name each runtime gives it', () => {
    stops(classifyToolCall(null, { CommandLine: 'rm -rf /', Cwd: '/' }, { name: 'run_command' }))
    passes(classifyToolCall(null, { CommandLine: 'ls -la' }, { name: 'run_command' }))
    stops(classifyToolCall(null, { cmd: 'git push -f' }))
  })

  test('reads a relative target from the working folder the call names', () => {
    stops(
      classifyToolCall(null, { command: 'rm -rf *', dir_path: '/' }, { name: 'run_shell_command' }),
    )
    stops(classifyToolCall(null, { command: ['rm', '-rf', 'etc'], workdir: '/' }))
    stops(classifyToolCall(null, { CommandLine: 'rm -rf *', Cwd: '/usr' }, { name: 'run_command' }))
    passes(classifyToolCall(null, { command: 'rm -rf *', cwd: '/home/ana/proj' }))
  })

  test('a shell call with no readable command asks, by name or by the kind the protocol gives', () => {
    stops(classifyToolCall(null, {}, { name: 'run_command' }))
    stops(classifyToolCall(null, {}, { kind: 'execute' }))
    stops(classifyToolCall(null, undefined, { kind: 'execute' }))
    passes(classifyToolCall(null, { path: 'a.txt' }, { kind: 'read' }))
  })

  test('input sent to a running task is read as a command', () => {
    stops(
      classifyToolCall(
        null,
        { Action: 'send_input', TaskId: 't', Input: 'rm -rf ~' },
        { name: 'manage_task' },
      ),
    )
    passes(classifyToolCall(null, { Action: 'list' }, { name: 'manage_task' }))
  })
})

describe('an MCP call wrapped by the runtime', () => {
  const wrapped = (tool: string, args: Record<string, unknown>) => ({
    ServerName: 'nuphos-tools',
    ToolName: tool,
    Arguments: args,
  })

  test('is read as the tool it runs', () => {
    stops(guardToolCall(null, wrapped('update_box', { deviceId: 'b1', action: 'delete' })))
    stops(guardToolCall(null, wrapped('local_exec', { command: 'rm -rf /' })))
    passes(guardToolCall(null, wrapped('local_exec', { command: 'ls' })))
    passes(guardToolCall(null, wrapped('update_box', { deviceId: 'b1', action: 'stop' })))
  })
})
