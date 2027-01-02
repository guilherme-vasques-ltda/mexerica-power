// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CircleAlert } from 'lucide-react'
import { useContext } from 'react'

import { t } from '../../../i18n'
import { ConversationRefreshButton } from '../../../mexerica/chat-connect/ConversationRefreshButton'
import { REPLY_CUT } from '../../../mexerica/cut-reply/continueReply'
import { CutReplyLine } from '../../../mexerica/cut-reply/CutReplyLine'
import { MoveToOpenCode2Button } from '../../../mexerica/opencode-2/MoveToOpenCode2'
import { ChooseModelButton } from '../../../mexerica/turn-failure/ChooseModelButton'
import { interruptionText, nextStepText } from '../../../mexerica/turn-failure/interruption'
import { limitGoesOnText } from '../../../mexerica/turn-failure/limit-notice'
import { failureReason, failureText } from '../../../mexerica/turn-failure/reason'
import { voiceNotRunText } from '../../../mexerica/voice/voice-mark'
import { InstallButton } from '../../../views/settings/InstallAgentButton'

import { FailureRow } from './FailureRow'
import { CopyMessageButton } from './messageActions'
import { normalizeAgentError } from './stall'
import { TurnSwitchAgentContext } from './turnFailureActions'

import type { TurnInterruptedPart } from './parts'

const HEADLINE: Record<TurnInterruptedPart['reason'], string> = {
  cancelled: t('Turn stopped.'),
  timeout: t('Turn timed out.'),
  error: t('Turn failed.'),
}

export function TurnInterruptedPartView({ part }: { part: TurnInterruptedPart }) {
  // Mexerica: a known reason is said in the person's language; the server's own line is the fallback.
  const known = part.reason === 'cancelled' ? 'unknown' : failureReason(part.message, part)
  // The code the server names comes first; its English line is only what an older server sends.
  // A Task that ended without an answer (MEP-1739), or one answered again by itself (MEP-3161): the server's line is already in the person's language.
  const detail =
    voiceNotRunText(part.code) ??
    limitGoesOnText(part.code) ??
    (part.code === 'no_reply' || part.code === 'answers_again'
      ? part.message
      : interruptionDetail(part, known))
  const copyText = [HEADLINE[part.reason], detail, part.createdAt].filter(Boolean).join('\n')
  const turnSwitch = useContext(TurnSwitchAgentContext)

  if (part.code === REPLY_CUT) return <CutReplyLine part={part} />
  if (part.fix === 'choose_model')
    return (
      <FailureRow fix={<ChooseModelButton />} copyText={copyText}>
        {part.message}
      </FailureRow>
    )

  if (known === 'project_plugins')
    return (
      <FailureRow
        fix={
          turnSwitch?.partId === part.id && turnSwitch.onThisComputer ? (
            <MoveToOpenCode2Button />
          ) : undefined
        }
        copyText={copyText}
      >
        <span className="font-medium text-secondary">{t('The reply failed.')}</span> {detail}
      </FailureRow>
    )

  // The agent itself could not run the turn: the row a Bot chat shows, with Switch runtime.
  if (part.cause) {
    const actions = turnSwitch?.partId === part.id ? turnSwitch : undefined

    return (
      <>
        <FailureRow
          fix={
            actions?.reinstall ? (
              <InstallButton provider={actions.reinstall} />
            ) : (
              <ConversationRefreshButton partId={part.id} />
            )
          }
          onSwitchAgent={actions?.switchAgent}
          onSetUpFallback={actions?.setUpFallback}
          copyText={copyText}
        >
          <span className="font-medium text-secondary">{HEADLINE[part.reason]}</span>
          {detail && <> {detail}</>}
          {part.repeats && <span className="tabular-nums"> ×{part.repeats}</span>}
        </FailureRow>
        {actions?.fallbackDialog}
      </>
    )
  }

  return (
    <div className="group/interrupted flex flex-wrap items-start gap-1.5 text-[12.5px] text-tertiary">
      <CircleAlert className="mt-[2px] h-3.5 w-3.5 shrink-0 text-status-danger" />
      <span className="min-w-32 flex-1">
        <span className="font-medium text-secondary">{HEADLINE[part.reason]}</span>
        {detail && <> {detail}</>}
        {part.repeats && <span className="tabular-nums"> ×{part.repeats}</span>}
      </span>
      {part.reason !== 'cancelled' && (
        <span className="flex shrink-0 items-center gap-0.5">
          <ConversationRefreshButton partId={part.id} />
          <CopyMessageButton text={copyText} label={t('Copy')} />
        </span>
      )}
    </div>
  )
}

function interruptionDetail(part: TurnInterruptedPart, known: ReturnType<typeof failureReason>) {
  const nextStep = part.reason === 'error' ? nextStepText(part.message) : undefined

  if (nextStep) return nextStep
  if (part.reason === 'timeout' || known === 'timeout') return t('The reply took too long.')
  if (known === 'offline' && part.cause !== 'offline') return undefined
  if (known !== 'unknown') return failureText(known)
  if (!part.cause && part.reason !== 'cancelled') return undefined

  return interruptionText(part.message) ?? normalizeAgentError(part.message)
}
