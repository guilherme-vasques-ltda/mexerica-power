import { z } from 'zod'

import { COMPUTER_PAUSED_TEXT, STOP_MARK_UNCONFIRMED } from '@/mexerica/computer-access/standing'
import { terminalAccess, withTerminalDecision } from '@/mexerica/computer-access/terminal'

import { withLabel } from './labeling'
import { createLocalExecTool, pickDevice } from './local-tools'

import type { LocalExecDevice, LocalExecTurn, LocalExecToolResult } from './local-tools'

/** write always submits: any trailing line ending, real or escaped, becomes exactly one Enter. */
const lineEnding = /(?:[\r\n]|\\[rn])$/

function submitted(data: string): string {
  let input = data

  while (lineEnding.test(input)) input = input.replace(lineEnding, '')

  return `${input}\r`
}

/** Shares local_exec's device selection, ownership, membership and audit boundary. */
export function createLocalTerminalTool(
  devices: LocalExecDevice[],
  turn: LocalExecTurn,
  standing: typeof terminalAccess = terminalAccess,
): unknown {
  const exec = createLocalExecTool(devices, turn, 'terminal') as {
    execute: (input: {
      label: string
      command: string
      device?: string
    }) => Promise<LocalExecToolResult>
  }

  return withLabel(
    {
      description:
        'Open and operate a shared local terminal in the Desktop conversation dock. ' +
        'The user and agent can both send input to the same shell; human input does not disable agent input. The selected Desktop must be online; the conversation can be in the background. ' +
        'Use action=open, then the returned terminalId for read, write or interrupt. ' +
        "action=list returns the terminals already in this conversation's dock, including ones the user opened; list first when the user refers to their terminal. " +
        'write types data and presses Enter once, so send the command alone. read returns bounded recent output, not proof a command completed. ' +
        'The shell persists between calls until the tab closes. Output may contain ANSI codes. ' +
        'Terminals in other conversations are not accessible. ' +
        'A request to open a terminal and run a command belongs here: NEVER emulate it by using local_exec to launch or drive an external terminal app. Follow the same local command authorization rules.',
      execute: async (input: {
        action: string
        terminalId?: string
        data?: string
        cwd?: string
        device?: string
      }) => {
        const { device, ...request } = input

        if (request.data !== undefined) request.data = submitted(request.data)
        const body = JSON.stringify({ ...request, teamId: turn.teamId, sessionId: turn.sessionId })
        // Standing access (MEP-393): outside the computer's switch, the owner answers on the
        // chat card; an unknown device is left to local_exec's own refusal.
        const picked = pickDevice(devices, device)
        const target = devices.find((candidate) => candidate.deviceId === picked)
        const decision = target ? await standing(turn, target) : ({ access: 'switch' } as const)

        if (decision.access === 'unconfirmed') return { error: STOP_MARK_UNCONFIRMED }
        if (decision.access === 'paused') return { error: COMPUTER_PAUSED_TEXT }
        if (decision.access === 'refused')
          return {
            error: `Terminal access was not approved for ${target?.label ?? ''}, so nothing ran.`,
          }
        const command = withTerminalDecision(body, decision)
        const result = await exec.execute({ label: 'Desktop terminal', device, command })

        if ('error' in result) return result
        if (result.exitCode !== 0) return { error: result.stderr }

        return JSON.parse(result.stdout) as unknown
      },
    },
    {
      action: z.enum(['list', 'open', 'read', 'write', 'interrupt']),
      terminalId: z.string().min(1).max(200).optional(),
      data: z.string().max(65536).optional(),
      cwd: z.string().min(1).max(4096).optional(),
      device: z.string().optional(),
    },
  )
}
