// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Collapsible } from '@base-ui/react/collapsible'
import clsx from 'clsx'
import { ChevronRight, ShieldCheck, Terminal, Wrench } from 'lucide-react'
import { useContext, useState } from 'react'

import { t } from '../../../i18n'
import { readActed } from '../../../mexerica/act-alone/acted'
import { ActedLine } from '../../../mexerica/act-alone/ActedLine'
import { RefusedChannelLine } from '../../../mexerica/activity-detail/RefusedChannelLine'
import { SavedAnswerLine } from '../../../mexerica/saved-answers/SavedAnswerLine'
import { readUsedSavedAnswer } from '../../../mexerica/saved-answers/used'
import { FileChanges } from '../../../mexerica/approvals/FileChanges'
import { PocketCode } from '../../../mexerica/pocket/PocketCode'
import { stepAsks } from '../../../mexerica/approvals/what-it-asks'
import { detailsInput, isWithheldInput } from '../../../mexerica/chat/approval-copy'
import { readCreatedItem } from '../../../mexerica/chat/created-item'
import { heldPayment } from '../../../mexerica/payment-card/payment-field'
import { CreatedItemLine } from '../../../mexerica/chat/CreatedItemLine'
import { ottoApprovalShowsPost, ottoPostSaysAll } from '../../../mexerica/otto/tool-labels'
import { serverApprovalQuestion } from '../../../mexerica/todoist/tool-labels'
import { nativeToolLabel, shortToolName } from '../../../mexerica/tool-labels'
import { OttoApprovalPost } from '../../../mexerica/otto/OttoApprovalPost'
import { ConnectorDiagnostic } from '../../../mexerica/chat-connect/ConnectorDiagnostic'
import {
  isCatalogExecution,
  readConnectorDiagnostic,
} from '../../../mexerica/chat-connect/connector-diagnostic'

import { approvalForToolPart, ApprovalCardsContext } from './decisionAnswers'
import { useToolApproval } from '../../channels/useToolApproval'

import { CardConversationContext } from './connectCardContext'
import { StoredApproval } from './StoredApproval'
import { AuthorizationApprovalActions } from './AuthorizationActions'
import { CodeSection, CommandTerminalView } from './CommandTerminalView'
import { disclosureControlClass, LoadingText, ToolElapsedBadge } from './partChrome'
import { asksHere, AuthorizationActionContext, describeAutoAuthorization } from './parts'
import {
  extractCommandOutput,
  getCommandFromInput,
  getToolErrorText,
  getToolLabel,
  isCommandTool,
} from './toolPartUtils'

import type { ToolPart } from './parts'

export function ToolPartView({
  part,
  now,
  initiallyOpen = false,
  restoredApproval = false,
}: {
  part: ToolPart
  now: number
  /** Start with the details shown — a run of one call opens straight to them. */
  initiallyOpen?: boolean
  restoredApproval?: boolean
}) {
  // An approval request for a command opens itself; a finished command collapses again.
  // Mexerica: any other call keeps its details folded; its approval card says what it does (MEP-983).
  // Mexerica: a post to publish or schedule opens too, so the whole text is seen before approving.
  const [open, setOpen] = useState(
    (initiallyOpen || part.state === 'approval-requested') &&
      (isCommandTool(part) || ottoApprovalShowsPost(part.toolName)),
  )
  // Its approval card says the action; any other call keeps its details in view.
  const input =
    part.toolName === 'local_cua' &&
    part.approval?.hasNativeCuaSummary &&
    isWithheldInput(part.input)
      ? undefined
      : detailsInput(part.input)
  const card = approvalForToolPart(useContext(ApprovalCardsContext), part)
  const storedEnd = card && card.status !== 'waiting' && card.status !== 'finished'
  const approvalOpen = !card || (card.status === 'waiting' && card.canAnswer)
  const done = storedEnd || part.state === 'output-available' || part.state === 'output-error'
  const payment = part.approval?.payment ?? heldPayment(part)
  const label = payment ? t('Make a payment') : getToolLabel(part)
  // Mexerica: what the server asks is read whole on its card (MEP-1975, MEP-1961).
  const question = serverApprovalQuestion(part.toolName, part.input)
  const commandTool = isCommandTool(part)
  const post = ottoApprovalShowsPost(part.toolName)
  const postSaysAll = post && ottoPostSaysAll(part.input)
  const asking = part.state === 'approval-requested' && approvalOpen
  // While its card asks, all there is to read is on the card.
  const onCard =
    asksHere(useContext(AuthorizationActionContext), part.toolCallId, part.approval?.id) && asking
  const asks = stepAsks(part, label, question)
  // What the card says another way: the post drawn as it goes out, or a computer action in words.
  const told = postSaysAll || (!question && part.approval?.hasNativeCuaSummary)
  const folded = input === undefined ? undefined : told ? (asks.input ?? asks.rest) : asks.rest
  // Nothing to read, nothing to approve.
  const known = Boolean(payment ?? question ?? part.approval?.hasNativeCuaSummary) || asks.known
  const conversation = useContext(CardConversationContext)
  const reply = useToolApproval(
    conversation?.sessionId ?? '',
    part.toolCallId,
    conversation?.teamId ?? '',
    card?.waitId,
  )
  const hasLiveOutput = Boolean(part.liveOutput?.stdout || part.liveOutput?.stderr)
  const catalog = done && commandTool && isCatalogExecution(getCommandFromInput(part.input))
  const payload = catalog
    ? extractCommandOutput(part.output).stdout || part.errorText
    : part.errorText
  const diagnosis =
    done && !storedEnd && (!commandTool || catalog)
      ? (readConnectorDiagnostic(part.output) ?? readConnectorDiagnostic(payload))
      : null

  const [openedFor, setOpenedFor] = useState({
    commandTool,
    done,
    state: part.state,
    id: part.toolCallId,
    hasLiveOutput,
  })

  if (
    openedFor.commandTool !== commandTool ||
    openedFor.done !== done ||
    openedFor.state !== part.state ||
    openedFor.id !== part.toolCallId ||
    openedFor.hasLiveOutput !== hasLiveOutput
  ) {
    setOpenedFor({
      commandTool,
      done,
      state: part.state,
      id: part.toolCallId,
      hasLiveOutput,
    })
    if (part.state === 'approval-requested' && commandTool) setOpen(true)
    else if (commandTool && done) setOpen(false)
    else if (commandTool && hasLiveOutput && !openedFor.hasLiveOutput) setOpen(true)
  }

  if (diagnosis && diagnosis.provider === (catalog ? 'mexerica_plugins' : 'mcp'))
    return <ConnectorDiagnostic key={part.toolCallId} initial={diagnosis} />
  // Mexerica: a task, contact or note the agent created reads as one line (MEP-983).
  const created = part.state === 'output-available' && readCreatedItem(part.toolName, part.output)

  if (created) return <CreatedItemLine item={created} />
  // Mexerica: a new name or face set without asking reads as one line too, with its undo (MEP-1707).
  const acted = part.state === 'output-available' && readActed(part.toolName, part.output)

  if (acted) return <ActedLine item={acted} />
  // Mexerica: a kept answer the Agent used reads as its own line, with the ways out.
  const used = part.state === 'output-available' && readUsedSavedAnswer(part.toolName, part.output)

  if (used) return <SavedAnswerLine used={used} />
  // Mexerica: what nobody was there to approve says what would let it run.
  if (part.needsFullAccess && part.errorText) return <RefusedChannelLine text={part.errorText} />

  return (
    <div className="text-[12.5px]" data-tool-call-id={part.toolCallId}>
      <button
        disabled={onCard}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          setOpen((v) => !v)
        }}
        onClick={(event) => {
          if (event.detail !== 0) return
          setOpen((v) => !v)
        }}
        className={clsx(
          disclosureControlClass,
          'group inline-flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden text-tertiary transition-colors hover:text-secondary',
        )}
      >
        {!done ? (
          <>
            {commandTool ? (
              <Terminal className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} />
            ) : (
              <Wrench className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} />
            )}
            <LoadingText className="min-w-0 truncate text-left">{label}</LoadingText>
            <ToolElapsedBadge part={part} now={now} />
          </>
        ) : (
          <>
            {commandTool ? (
              <Terminal className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} />
            ) : (
              <Wrench className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} />
            )}
            <span className="min-w-0 truncate text-left">{label}</span>
            <ToolElapsedBadge part={part} now={now} />
          </>
        )}
        <ChevronRight
          className={clsx(
            'w-3.5 h-3.5 flex-shrink-0 transition-all',
            onCard && 'hidden',
            open ? 'rotate-90 opacity-60' : 'opacity-0 group-hover:opacity-60',
          )}
          strokeWidth={1.8}
        />
      </button>
      {/* Do not merely CSS-hide this subtree. CodeSection formats arbitrary
          output eagerly, and historical log results can be several MB; the
          Collapsible panel unmounts once its closing transition ends. */}
      <Collapsible.Root open={open && !onCard}>
        <Collapsible.Panel className="t-acc-collapsible">
          <div className="pt-2.5 space-y-1.5">
            {part.authorization?.decision === 'allow' && part.authorization.triggeredBy && (
              <div className="flex items-start gap-1.5 rounded-md border border-line-control/70 bg-surface-muted px-2.5 py-1.5 text-[11.5px] leading-4 italic text-tertiary">
                <span className="flex h-4 flex-shrink-0 items-center">
                  <ShieldCheck className="h-3 w-3" strokeWidth={2} />
                </span>
                <span>{describeAutoAuthorization(part.authorization.triggeredBy)}</span>
              </div>
            )}
            {(part.approval?.approved !== undefined || part.authorization?.resolved) && (
              <div className="flex items-start gap-1.5 rounded-md border border-line-control/70 bg-surface-muted px-2.5 py-1.5 text-[11.5px] leading-4 italic text-tertiary">
                <span className="flex h-4 flex-shrink-0 items-center">
                  <ShieldCheck className="h-3 w-3" strokeWidth={2} />
                </span>
                <span>
                  {(part.approval?.approved ?? part.authorization?.resolved === 'approved')
                    ? t('You approved this command.')
                    : t('You declined this command.')}
                </span>
              </div>
            )}
            {commandTool ? (
              <CommandTerminalView part={storedEnd ? { ...part, errorText: undefined } : part} />
            ) : (
              <>
                {post ? (
                  <OttoApprovalPost input={part.input} />
                ) : (
                  input !== undefined &&
                  !asks.changes && <CodeSection label={t('Input')} value={input} />
                )}
                {asks.changes && part.state !== 'approval-requested' && (
                  <FileChanges changes={asks.changes} />
                )}
                {part.output !== undefined && (
                  <CodeSection label={t('Output')} value={part.output} />
                )}
                {part.errorText && !storedEnd && (
                  <CodeSection label={t('Error')} value={getToolErrorText(part)} />
                )}
              </>
            )}
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
      {card && storedEnd && <StoredApproval key={card.waitId} card={card} />}
      {asking && (
        <AuthorizationApprovalActions
          toolCallId={part.toolCallId}
          approvalId={part.approval?.id}
          nativeApprovalId={part.approval?.hasNativeCuaSummary ? part.approval.id : undefined}
          explainId={part.approval?.explainable ? part.approval.id : undefined}
          reason={part.authorization?.reason}
          risk={part.approval?.risk}
          automation={part.approval?.automation}
          payment={payment}
          sent={part.input}
          known={known}
          onAskAgain={card?.askAgain ? () => void reply.decide('again') : undefined}
          action={question ? nativeToolLabel(shortToolName(part.toolName)) : asks.action}
          reply={card && !restoredApproval && conversation ? reply : undefined}
          details={
            folded === undefined ? undefined : () => <PocketCode label={t('Data')} value={folded} />
          }
        >
          {question && (
            <p className="whitespace-pre-wrap break-words text-[13px] text-main">{question}</p>
          )}
          {!payment && (question ?? !part.approval?.hasNativeCuaSummary) && (
            <>
              {asks.line && !question && (
                <p className="whitespace-pre-wrap break-words text-[13px] text-main">{asks.line}</p>
              )}
              {post && <OttoApprovalPost input={part.input} />}
              {asks.changes && <FileChanges changes={asks.changes} />}
              {asks.command && (
                <PocketCode command label={t('Command|noun')} value={asks.command} />
              )}
              {asks.input !== undefined && !postSaysAll && (
                <PocketCode label={t('Data')} value={asks.input} />
              )}
            </>
          )}
        </AuthorizationApprovalActions>
      )}
    </div>
  )
}
