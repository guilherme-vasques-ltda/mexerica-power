// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { callJson, teamQuery } from '../agent/http.ts'

import type { MethodCommand, MethodResult } from '../../src/mexerica/methods/contract.ts'

export const memoryMethodChannels = {
  'mexerica:memoryMethods': (_event: unknown, teamId: string, cmd: MethodCommand) => {
    if (typeof teamId !== 'string' || !/^[a-f0-9]{24}$/u.test(teamId))
      throw new Error('Invalid team')
    const path = `/agent/memory-methods${teamQuery(teamId)}`

    switch (cmd.kind) {
      case 'list':
        return callJson<MethodResult>('GET', path)
      case 'confirm':
      case 'approve':
      case 'reject':
      case 'promote':
      case 'withdraw':
        return callJson<MethodResult>('POST', path, cmd)
      default:
        throw new Error('Invalid method command')
    }
  },
}
