// Copyright Guilherme Vasques Ltda. See NOTICE.
import { useState } from 'react'

import { ApprovalReplyStatus } from '../../src/components/channels/ApprovalReplyStatus'
import { ToolApprovalDetails } from '../../src/components/channels/ToolApprovalDetails'
import { useToolApproval } from '../../src/components/channels/useToolApproval'
import { ApprovalCard } from '../../src/mexerica/approvals/ApprovalCard'
import { ExpiredApprovals } from '../../src/mexerica/approvals/ExpiredApprovals'
import { PocketLine } from '../../src/mexerica/pocket/PocketLine'

import { FIXTURE_SESSION, FIXTURE_TEAM, openedAt } from './mock-api'

import type { Scenario } from './address'
import type { ToolApprovalChoice } from '../../src/api/agent-chat-types'

const BOT = 'Agente do Catálogo'
const COMMAND = 'bun test catalogo.test.ts'
const TOOL_CALL = 'fixture-call'
const WAIT = 'fixture-approval'
const TITLE = 'Rodar os testes do catálogo'
const WHY = 'A conferência encontra produtos repetidos antes de atualizar a planilha.'

function PendingApproval({ initialFailure }: { initialFailure: boolean }) {
  const reply = useToolApproval(FIXTURE_SESSION, TOOL_CALL, FIXTURE_TEAM, WAIT)
  const [choice, setChoice] = useState<ToolApprovalChoice>()
  const answered = reply.result?.ok === true

  function decide(next: ToolApprovalChoice) {
    setChoice(next)
    void reply.decide(next)
  }

  return (
    <ApprovalCard
      agentId={FIXTURE_SESSION}
      name={BOT}
      action={TITLE}
      disabled={reply.sending}
      answered={answered}
      onAllow={() => decide('allow')}
      onDeny={() => decide('reject')}
      status={
        answered ? (
          <PocketLine end="done" role="status">
            {choice === 'allow' ? 'Aprovação simulada.' : 'Recusa simulada.'}
          </PocketLine>
        ) : (
          <ApprovalReplyStatus
            {...reply}
            failed={reply.failed || (initialFailure && choice === undefined)}
          />
        )
      }
    >
      <ToolApprovalDetails description={WHY} command={COMMAND} />
    </ApprovalCard>
  )
}

export function ApprovalScenario({ scenario }: { scenario: Scenario }) {
  if (scenario !== 'approval-expired') {
    return <PendingApproval initialFailure={scenario === 'approval-error'} />
  }

  return (
    <ExpiredApprovals
      approvals={[
        {
          waitId: WAIT,
          toolCallId: TOOL_CALL,
          title: TITLE,
          description: WHY,
          input: { command: COMMAND },
          at: openedAt - 60 * 60 * 1000,
          askAgain: true,
        },
      ]}
      sessionId={FIXTURE_SESSION}
      teamId={FIXTURE_TEAM}
      botName={BOT}
    />
  )
}
