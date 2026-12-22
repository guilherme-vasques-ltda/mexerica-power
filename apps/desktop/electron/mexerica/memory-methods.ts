// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AtlasHttpError, callJson, teamQuery } from '../agent/http.ts'

import type {
  MethodProposalCommand,
  MethodProposalResult,
} from '../../src/mexerica/method-proposal/contract.ts'
import type { MethodCommand, MethodResult } from '../../src/mexerica/methods/contract.ts'

const validTeam = (teamId: unknown): teamId is string =>
  typeof teamId === 'string' && /^[a-f0-9]{24}$/u.test(teamId)

type OpenResult = MethodProposalResult<{ kind: 'open'; sessionId: string }>

/** A server from before proposals answers 404. */
function openProposal(path: string): Promise<OpenResult> {
  return callJson<OpenResult>('GET', path).catch((error: unknown) => {
    if (error instanceof AtlasHttpError && error.status === 404) return null
    throw error
  })
}

export const memoryMethodChannels = {
  'mexerica:memoryMethods': (_event: unknown, teamId: string, cmd: MethodCommand) => {
    if (!validTeam(teamId)) throw new Error('Invalid team')
    const path = `/agent/memory-methods${teamQuery(teamId)}`

    switch (cmd.kind) {
      case 'list':
        return callJson<MethodResult>('GET', path)
      case 'confirm':
      case 'approve':
      case 'reject':
      case 'promote':
      case 'withdraw':
      case 'remove':
        return callJson<MethodResult>('POST', path, cmd)
      default:
        throw new Error('Invalid method command')
    }
  },
  'mexerica:methodProposals': (_event: unknown, teamId: string, cmd: MethodProposalCommand) => {
    if (!validTeam(teamId)) throw new Error('Invalid team')
    if (cmd.kind === 'open') {
      if (!/^[\w.:-]{1,128}$/u.test(cmd.sessionId)) throw new Error('Invalid conversation')

      return openProposal(
        `/agent/method-proposals/${encodeURIComponent(cmd.sessionId)}${teamQuery(teamId)}`,
      )
    }
    if (!/^[a-f0-9]{64}$/u.test(cmd.id)) throw new Error('Invalid proposal')

    return callJson<MethodProposalResult<typeof cmd>>(
      'POST',
      `/agent/method-proposals/${cmd.id}/answer${teamQuery(teamId)}`,
      { revision: cmd.revision, accept: cmd.accept },
    )
  },
}
