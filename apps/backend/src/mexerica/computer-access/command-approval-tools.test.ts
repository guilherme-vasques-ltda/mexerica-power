// The approval reaches every tool that acts on a computer outside the agent's own shell.
import { beforeEach, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentDeviceAudit } from '@/lib/test/doubles/agent-devices-audit'
import { useAgentDeviceDispatch } from '@/lib/test/doubles/agent-devices-dispatch'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useAgentDeviceUpload } from '@/lib/test/doubles/agent-devices-upload'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { AgentConversation } from '@/lib/agent/db'
import type { TeamMembership } from '@/lib/identity/types'

const teamId = '123456789012345678901234'
let dispatched: string[]
let uploads: number
let asked: string[]
let answer: string | null

useAgentDeviceStore({ isActiveTeamMember: async () => true })
useAgentDeviceAudit({
  recordDeviceExecAudit: async () => {},
})
useAgentDeviceDispatch({
  dispatchLocalExec: async (_user, _device, command) => {
    dispatched.push(command)

    return { status: 'ok', result: { stdout: '{}', stderr: '', exitCode: 0 } }
  },
})
useAgentDeviceUpload({
  dispatchLocalUpload: async () => {
    uploads++

    return { groupId: 'group', fileName: 'f', size: 1 }
  },
})
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'EDITOR' } as TeamMembership) })
useAgentDb({
  getConversationBySessionId: () =>
    Promise.resolve({
      sessionId: 's1',
      userId: 'u1',
      teamId,
      participantIds: ['u1'],
    } as unknown as AgentConversation),
})

const { createLocalExecTool } = await import('@/lib/agent/tools-skilled/local-tools')
const { createLocalTerminalTool } = await import('@/lib/agent/tools-skilled/local-terminal')
const { createLocalUploadTool } = await import('@/lib/agent/tools-skilled/local-upload')
const { gateComputerTools } = await import('./command-approval')

type Tool = { execute: (input: unknown, options: unknown) => Promise<unknown> }

const devices = [{ deviceId: 'd1', label: 'Runtime' }]
const turn = {
  userId: 'u1',
  teamId,
  sessionId: 's1',
  origin: 'user' as const,
}
const approve = async (device: { label: string }, action: string) => {
  asked.push(`${device.label}: ${action}`)

  return answer
}
const gated = (name: string, tool: unknown) =>
  gateComputerTools({ [name]: tool }, () => devices, approve)[name] as Tool

beforeEach(() => {
  dispatched = []
  uploads = 0
  asked = []
  answer = null
})

test('local_exec runs nothing when the command is not approved', async () => {
  answer = 'Not run: the command was not approved in the conversation.'
  const tool = gated('local_exec', createLocalExecTool(devices, turn))

  expect(await tool.execute({ label: 'run', command: 'rm -rf /tmp/x' }, {})).toEqual({
    error: answer,
  })
  expect(asked).toEqual(['Runtime: rm -rf /tmp/x'])
  expect(dispatched).toEqual([])
})

test('local_exec runs an approved command', async () => {
  const tool = gated('local_exec', createLocalExecTool(devices, turn))

  expect(await tool.execute({ label: 'run', command: 'ls' }, {})).toMatchObject({ exitCode: 0 })
  expect(dispatched).toEqual(['ls'])
})

test('the dock terminal asks before typing a command, not before reading it', async () => {
  answer = 'Not run: the command was not approved in the conversation.'
  const tool = gated(
    'local_terminal',
    createLocalTerminalTool(devices, turn, async () => ({ access: 'switch' })),
  )

  expect(
    await tool.execute({ label: 'run', action: 'write', terminalId: 't', data: 'curl -o f x' }, {}),
  ).toEqual({ error: answer })
  expect(dispatched).toEqual([])
  expect(await tool.execute({ label: 'read', action: 'read', terminalId: 't' }, {})).toEqual({})
  expect(asked).toEqual(['Runtime: curl -o f x'])
})

test('a file transfer asks too, and a refusal transfers nothing', async () => {
  answer = 'Not run: the command was not approved in the conversation.'
  const tool = gated('local_upload', createLocalUploadTool(devices, turn))

  expect(await tool.execute({ label: 'upload', path: '/secret' }, {})).toEqual({ error: answer })
  expect(uploads).toBe(0)
  expect(asked).toEqual(['Runtime: upload /secret'])
})

test('without an approval of its own the tool runs as before', async () => {
  const exec = createLocalExecTool(devices, turn)
  const tool = gateComputerTools({ local_exec: exec }, () => devices, undefined).local_exec as Tool

  expect(tool).toBe(exec as Tool)

  expect(await tool.execute({ label: 'run', command: 'ls' }, {})).toMatchObject({ exitCode: 0 })
  expect(asked).toEqual([])
})
