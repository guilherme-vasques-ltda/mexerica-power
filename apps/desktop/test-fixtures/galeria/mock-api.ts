// Copyright Guilherme Vasques Ltda. See NOTICE.
import type { ToolApprovalChoice, ToolApprovalResult } from '../../src/api/agent-chat-types'
import type { ComputerWaitDraft } from '../../src/mexerica/computer-wait/contract'

export const EXPIRED_MESSAGE = 'Confira se a planilha de estoque tem produtos repetidos.'
export const FIXTURE_SESSION = 'fixture-catalogo'
export const FIXTURE_TEAM = 'fixture'
export const openedAt = Date.now()

export function installFixtureApi() {
  Object.defineProperty(window, 'api', {
    value: {
      agentDecideToolApproval: async (
        _sessionId: string,
        _callId: string,
        _teamId: string,
        choice: ToolApprovalChoice,
      ): Promise<ToolApprovalResult> => {
        await new Promise((resolve) => setTimeout(resolve, 250))

        return { ok: true, late: choice === 'again' }
      },
      mexericaComputerWaitDraft: async (): Promise<ComputerWaitDraft> => ({
        sourceWaitId: 'fixture-expired',
        status: 'expired',
        text: EXPIRED_MESSAGE,
        automaticSend: false,
      }),
      mexericaDismissComputerWaitDraft: async () => undefined,
    },
  })
}
