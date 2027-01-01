// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext, useRef, useState } from 'react'

import { api } from '../../../api'
import { COMPUTER_OPTIONS } from '../../../api/agent-input-request'
import { useTeamRole } from '../../../hooks/useTeamRole'
import { ChatConnectOr } from '../../../mexerica/chat-connect/ChatConnectOr'
import { isMexericaConnectorAvailable } from '../../../mexerica/connector-availability'
import { transcriptChoice } from '../../../mexerica/decision-files'
import { KeyRequestCard } from '../../../mexerica/images/FalKeyCard'
import { AgentReason } from '../../../mexerica/pocket/AgentReason'
import { PocketCard } from '../../../mexerica/pocket/PocketCard'
import { savesToVault } from '../../../mexerica/vault-card/vaultSecretModel'

import { ChoiceCard, WhyNotOpen } from './ChoiceCard'
import { ComputerCard } from './ComputerCard'
import { parseComputerRequest } from './computerCardModel'
import { CardConversationContext, ConnectCardContext } from './connectCardContext'
import { parseChoiceRequest } from './choiceRequest'
import {
  CONNECT_SELECTION_KEY,
  answeredBySelection,
  connectBlock,
  connectRowStatus,
  decisionRequestId,
  newConnectIds,
  parseConnectRequest,
  parseSecretRequest,
  withConnectIds,
} from './connectCardModel'
import { connectTitle } from './connectCardItems'
import { ConnectRow } from './ConnectCardRows'
import { allCredentialAccess, normalizeCredentialOptions } from './credentialAccess'
import { LazyConnectBindFlow } from './LazyConnectBindFlow'
import { currentQuestion } from './openQuestionParts'
import { PersonalConnectCard } from './PersonalConnectCard'
import { cardAnswerState } from './replyTarget'
import { SecretCard } from './SecretCard'
import { ToolPartView } from './ToolPartView'
import { isDecisionFailed } from './toolRuns'

import type { ConnectPhase, ConnectProvider, ConnectRowStatus } from './connectCardModel'
import type { CredentialSelectorControl } from './credentialSections'
import type { ToolPart } from './parts'
import type { CardAnswerState, DecisionCardRef } from './replyTarget'
import type { AgentCredentialOptions, AgentCredentialSelection } from '../../../api'
import type { TeamHomeBindFlowHandle } from '../../../views/cloud/team-home-bind-flow'

// Codex polls the link this way before treating a connect as failed: a bind can
// land a beat before the credential list shows it.
const CONFIRM_DELAYS_MS = [0, 500, 1000, 2000]

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function boundAfterConnect(
  teamId: string,
  provider: ConnectProvider,
  before: AgentCredentialSelection,
): Promise<{ options: AgentCredentialOptions; ids: string[] } | null> {
  let last: AgentCredentialOptions | null = null

  for (const delay of CONFIRM_DELAYS_MS) {
    await wait(delay)
    last = normalizeCredentialOptions(await api.agentGetCredentialOptions(teamId))
    const ids = newConnectIds(provider, before, allCredentialAccess(last))

    // Select only an unambiguous result; with several (a teammate bound one in
    // the same window) the row asks the user to pick in the credential picker.
    if (ids.length > 0) return { options: last, ids: ids.length === 1 ? ids : [] }
  }
  // Reconnecting an account the team already had adds no new id; select it if it is the only one.
  const existing = last ? allCredentialAccess(last)[CONNECT_SELECTION_KEY[provider]] : []

  return last && existing.length > 0
    ? { options: last, ids: existing.length === 1 ? existing : [] }
    : null
}

type Fresh = { forOptions: AgentCredentialOptions; options: AgentCredentialOptions }

// The newest bound credentials: options fetched right after a bind, until the
// panel's own copy refreshes past them.
function currentAvailable(
  credentials: CredentialSelectorControl | undefined,
  fresh: Fresh | null,
): AgentCredentialSelection | undefined {
  if (!credentials) return undefined

  return allCredentialAccess(
    fresh?.forOptions === credentials.options ? fresh.options : credentials.options,
  )
}

export function ConnectCard({
  toolCallId,
  teamId,
  providers,
  reason,
  state,
}: {
  toolCallId: string
  teamId?: string
  providers: ConnectProvider[]
  reason: string
  /** Whether the viewer may act on this question now, and if not, why. */
  state: CardAnswerState
}) {
  const ctx = useContext(ConnectCardContext)
  const credentials = ctx?.credentials
  // Binding a team's connector takes an administrator; unknown while they load.
  const role = useTeamRole(teamId)
  const canBindTeam = role === undefined ? undefined : role === 'ADMINISTRATOR'
  const [phases, setPhases] = useState<Partial<Record<ConnectProvider, ConnectPhase>>>({})
  // Options fetched right after a bind, used until the panel's own copy refreshes.
  const [fresh, setFresh] = useState<Fresh | null>(null)
  const bindFlowRef = useRef<TeamHomeBindFlowHandle>(null)
  const activeRef = useRef<{ provider: ConnectProvider; before: AgentCredentialSelection } | null>(
    null,
  )
  const boundRef = useRef(false)
  const interactive = Boolean(credentials && teamId) && state === 'open'
  const available = currentAvailable(credentials, fresh)
  const setPhase = (provider: ConnectProvider, phase: ConnectPhase) =>
    setPhases((prev) => ({ ...prev, [provider]: phase }))
  const statusOf = (provider: ConnectProvider): ConnectRowStatus =>
    credentials && available
      ? connectRowStatus(provider, phases[provider] ?? 'idle', credentials.value, available)
      : 'idle'

  function connect(provider: ConnectProvider) {
    if (!credentials || !available) return
    activeRef.current = { provider, before: available }
    boundRef.current = false
    setPhase(provider, 'connecting')
    bindFlowRef.current?.openIntegration(provider)
  }

  function onBound() {
    const active = activeRef.current

    if (!active || !teamId || !credentials) return
    boundRef.current = true
    void boundAfterConnect(teamId, active.provider, active.before)
      .then((found) => {
        if (!found) {
          setPhase(active.provider, 'error')

          return
        }
        setFresh({ forOptions: credentials.options, options: found.options })
        if (found.ids.length > 0) {
          credentials.onChange(withConnectIds(credentials.value, active.provider, found.ids))
        }
        setPhase(active.provider, 'idle')
      })
      .catch(() => setPhase(active.provider, 'error'))
  }

  function onDialogsClosed() {
    const active = activeRef.current

    activeRef.current = null
    if (active && !boundRef.current) setPhase(active.provider, 'cancelled')
  }

  function use(provider: ConnectProvider) {
    if (!credentials || !available) return
    const ids = available[CONNECT_SELECTION_KEY[provider]]

    if (ids.length === 1) credentials.onChange(withConnectIds(credentials.value, provider, ids))
  }

  return (
    <PocketCard
      data-tool-call-id={toolCallId}
      data-decision-question={reason || undefined}
      title={connectTitle(providers, useContext(CardConversationContext)?.name)}
      why={reason && <AgentReason text={reason} />}
    >
      <ul className="flex flex-col divide-y divide-line-control/60">
        {providers.map((provider) => (
          <ConnectRow
            key={provider}
            provider={provider}
            status={statusOf(provider)}
            interactive={interactive}
            blocked={canBindTeam === undefined ? undefined : connectBlock(provider, canBindTeam)}
            onConnect={() => connect(provider)}
            onUse={() => use(provider)}
          />
        ))}
      </ul>
      {/* What it connected is its answer, so only a card that connected nothing says why. */}
      {!providers.some((provider) => statusOf(provider) === 'connected') && (
        <WhyNotOpen state={state} className="mt-3" />
      )}
      {interactive && teamId && (
        <LazyConnectBindFlow
          ref={bindFlowRef}
          teamId={teamId}
          onChanged={onBound}
          onDialogsClosed={onDialogsClosed}
        />
      )}
    </PocketCard>
  )
}

/** A user decision: a Connect card when it lists `providers`, a secure input card when it names a `secretName`, a Computer card when it hands over a desktop, else its question card; the plain tool row until the input parses. */
export function DecisionToolPart({
  part: stored,
  now,
  teamId,
  canReply,
}: {
  part: ToolPart
  now: number
  teamId?: string
  canReply: boolean
}) {
  const openQuestions = useContext(ConnectCardContext)?.openQuestions
  const part = currentQuestion(stored, openQuestions)
  const failed = isDecisionFailed(part)
  const connect = failed ? null : parseConnectRequest(part.input)
  const secret = failed || connect ? null : parseSecretRequest(part.input)
  const computer = failed ? null : parseComputerRequest(part.input, part.output)
  const choice = failed || connect || secret || computer ? null : parseChoiceRequest(part.input)
  const requestId = decisionRequestId(part.output)
  const state = (card: Omit<DecisionCardRef, 'toolCallId' | 'requestId'>) =>
    cardAnswerState({ toolCallId: part.toolCallId, requestId, ...card }, openQuestions, canReply)

  if (connect) {
    const card = {
      toolCallId: part.toolCallId,
      teamId,
      reason: connect.reason,
      state: state({ question: connect.reason }),
    }

    if (connect.personal) return <PersonalConnectCard {...card} providers={connect.providers} />
    const providers = connect.providers.filter(isMexericaConnectorAvailable)

    return providers.length > 0 ? (
      <ConnectCard {...card} providers={providers} />
    ) : (
      <ToolPartView part={part} now={now} />
    )
  }
  if (secret) {
    const card = {
      toolCallId: part.toolCallId,
      requestId,
      state: state({ question: secret.reason, secretName: secret.name }),
    }

    return !secret.fields && savesToVault(part.input, part.output) ? (
      <KeyRequestCard {...card} name={secret.name} reason={secret.reason} />
    ) : (
      <SecretCard {...secret} {...card} />
    )
  }
  if (computer) {
    return (
      <ComputerCard
        {...computer}
        toolCallId={part.toolCallId}
        state={state({ question: computer.question, options: [...COMPUTER_OPTIONS] })}
      />
    )
  }
  if (choice) {
    const answer = state({ question: choice.question, options: choice.options })
    const plain = (
      <ChoiceCard
        {...transcriptChoice(choice)}
        requestId={requestId}
        toolCallId={part.toolCallId}
        state={answer}
        // An integration naming what this app cannot connect: never words the server refuses.
        selectOnly={answeredBySelection(part.input) && answer !== 'closed'}
      />
    )

    return (
      <ChatConnectOr
        card={{
          toolCallId: part.toolCallId,
          requestId,
          question: choice.question,
          options: choice.options,
        }}
        teamId={teamId}
        open={answer === 'open'}
        fallback={plain}
      />
    )
  }

  return <ToolPartView part={part} now={now} />
}
