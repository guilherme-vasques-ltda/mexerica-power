// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the wait for a pasted file adds its lines */
import clsx from 'clsx'
import { ArrowUp, ChevronDown, ListOrdered, LoaderCircle, Square } from 'lucide-react'
import { useId } from 'react'

import { t } from '../../../i18n'
import { useComposerSendKeyMode } from '../../../mexerica/composer-send/preference'
import { useStopGuard } from '../../../mexerica/composer-send/useStopGuard'
import { NewWorkPlace } from '../../../mexerica/where-it-runs/NewWorkPlace'
import { ComposerWhereItRuns } from '../../../mexerica/where-it-runs/ComposerWhereItRuns'
import { Button } from '../../ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../ui/menu'

import { isRichImageDrop } from './attachmentDrag'
import { BypassControlMenu } from './composerMenus'
import { ComposerTools } from './ComposerTools'
import { ComposerVoice } from './ComposerVoice'
import { AGENT_QUEUE_PLACEHOLDER } from './constants'
import { CredentialSelectorButton } from './CredentialSelectorButton'
import { OpenSlackThreadButton } from './ReadOnlyNotice'
import { RuntimeSelector } from './RuntimeSelector'
import { ComposerRuntime } from './RuntimeTrigger'
import { usePastedTextChips } from './usePastedTextChips'

import type { DraftPlace } from '../../../mexerica/where-it-runs/NewWorkPlace'
import type { AgentSlackThread } from '../../../api'
import type { Composer } from './Composer'
import type { ComposerVoiceScope } from './ComposerVoice'
import type {
  ComponentProps,
  ClipboardEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  RefObject,
} from 'react'

declare global {
  interface Window {
    __onde?: DraftPlace[]
  }
}

export function ComposerEditor({
  conversationLabel,
  hero,
  streaming,
  hasEditorContent,
  canCompleteSuggestion,
  hasNextPrompt,
  displayedPlaceholder,
  placeholderRef,
  editorRef,
  onInput,
  onKeyDown,
  onPaste,
  onCompositionStart,
  onCompositionEnd,
}: {
  conversationLabel?: string
  hero: boolean
  streaming: boolean
  hasEditorContent: boolean
  canCompleteSuggestion: boolean
  hasNextPrompt: boolean
  displayedPlaceholder: string
  placeholderRef: RefObject<HTMLSpanElement | null>
  editorRef: RefObject<HTMLDivElement | null>
  onInput: () => void
  onKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => void
  onPaste: (e: ClipboardEvent<HTMLDivElement>) => void
  onCompositionStart: () => void
  onCompositionEnd: () => void
}) {
  const pastes = usePastedTextChips()
  const labelId = useId()

  return (
    <div
      className={clsx(
        'relative min-w-0 flex-[1_1_5rem]',
        hasNextPrompt ? 'self-stretch' : 'self-center',
        hero ? 'text-[16px]' : 'text-[14.5px]',
      )}
    >
      {pastes.dialog}
      <span id={labelId} hidden>
        {conversationLabel ? t('Message {name}', { name: conversationLabel }) : t('Message')}
      </span>
      {!hasEditorContent && !hasNextPrompt && (
        <div className="pointer-events-none absolute start-0 top-0 z-0 flex max-w-full items-baseline gap-2">
          <span
            ref={placeholderRef}
            aria-hidden
            className="t-text-swap min-w-0 truncate leading-relaxed text-secondary"
          >
            {streaming ? AGENT_QUEUE_PLACEHOLDER : displayedPlaceholder}
          </span>
          {canCompleteSuggestion && (
            // Trails the suggestion so it reads as an instruction about
            // that sentence. The key cap carries it alone — spelling out
            // "to use" competed with the sentence it annotates — and
            // prints both the glyph and the word, the way the key itself
            // does, so neither has to be recognised on its own.
            <kbd
              title={t('Press Tab to use this suggestion')}
              className="flex flex-shrink-0 items-center gap-1 rounded border border-line-control px-1 py-px font-sans text-[10px] leading-4 text-tertiary"
            >
              <span className="text-[11px] leading-none">⇥</span>
              Tab
            </kbd>
          )}
        </div>
      )}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={onInput}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onClick={pastes.onClick}
        onDrop={(e) => {
          if (isRichImageDrop(e.dataTransfer)) e.preventDefault()
        }}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
        role="textbox"
        aria-multiline="true"
        aria-label="Message"
        aria-labelledby={labelId}
        aria-keyshortcuts={hasNextPrompt ? 'Tab ArrowRight Escape' : undefined}
        aria-placeholder={streaming ? AGENT_QUEUE_PLACEHOLDER : displayedPlaceholder}
        data-placeholder=""
        className={clsx(
          'atlas-composer relative z-10 w-full bg-transparent outline-none text-main max-h-48 overflow-auto leading-relaxed scrollbar-thin',
          'min-h-[1.625em]',
          hasNextPrompt && 'h-full',
        )}
      />
    </div>
  )
}

function SendControls({
  hero,
  readOnly,
  runtimeCanCancel = false,
  canSteer = false,
  canSendNow = false,
  slackThread,
  hasQueueablePayload,
  preparing,
  sendDisabled,
  sendBlockedReason,
  onConnectAgent,
  onSubmit,
  onSendNow,
  onQueue,
  onStop,
}: {
  hero: boolean
  readOnly: boolean
  runtimeCanCancel?: boolean
  canSteer?: boolean
  canSendNow?: boolean
  executing?: boolean
  slackThread?: AgentSlackThread | null
  hasQueueablePayload: boolean
  /** The send waits for a pasted file that is still being read. */
  preparing?: boolean
  sendDisabled: boolean
  /** Shown on the disabled button: why this message cannot go. */
  sendBlockedReason?: string | null
  /** Takes the send button's place while no agent can run. */
  onConnectAgent?: () => void
  onSubmit: () => void
  onSendNow?: () => void
  onQueue?: () => void
  onStop: () => void
}) {
  const sendKeyMode = useComposerSendKeyMode()
  const guarded = useStopGuard(onSubmit, onStop)

  if (readOnly && slackThread) return <OpenSlackThreadButton thread={slackThread} />
  if (runtimeCanCancel && !readOnly) {
    return (
      <div className="flex items-center gap-1.5">
        {!sendDisabled && hasQueueablePayload && (
          <button
            onClick={onSubmit}
            disabled={preparing}
            aria-busy={preparing}
            className={clsx(
              hero ? 'w-8 h-8 rounded-full' : 'w-7 h-7 rounded-md',
              'bg-action-primary hover:bg-action-primary/90 text-inverse flex items-center justify-center transition-colors',
            )}
            title={
              canSteer && sendKeyMode === 'enter-to-send'
                ? t('Send into the running turn')
                : t('Send response')
            }
          >
            {preparing ? (
              <LoaderCircle className="w-4 h-4 animate-spin" />
            ) : (
              <ArrowUp className="w-4 h-4" strokeWidth={2.4} />
            )}
          </button>
        )}
        {(canSteer || canSendNow) &&
          !preparing &&
          !sendDisabled &&
          hasQueueablePayload &&
          onQueue && (
            <Menu>
              <MenuTrigger
                className="flex h-7 w-5 items-center justify-center rounded-md text-secondary hover:bg-state-hover"
                aria-label={t('Send options')}
                title={t('Send options')}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </MenuTrigger>
              <MenuContent side="top" align="end">
                <MenuItem icon={<ArrowUp className="h-4 w-4" />} onClick={onSendNow ?? onSubmit}>
                  {t('Send now')}
                </MenuItem>
                <MenuItem icon={<ListOrdered className="h-4 w-4" />} onClick={onQueue}>
                  {t('Queue after this turn')}
                </MenuItem>
              </MenuContent>
            </Menu>
          )}
        <button
          {...guarded.stop}
          className={clsx(
            hero ? 'w-8 h-8 rounded-full' : 'w-7 h-7 rounded-md',
            'bg-action-primary hover:bg-action-primary/90 text-inverse flex items-center justify-center transition-colors',
          )}
          aria-label={t('Stop')}
          title={t('Stop')}
        >
          <Square className="w-3 h-3 fill-current" strokeWidth={2.2} />
        </button>
      </div>
    )
  }

  if (onConnectAgent && !readOnly) {
    return (
      <Button size="sm" onClick={onConnectAgent} className={hero ? 'rounded-full' : undefined}>
        {t('Connect a runtime')}
      </Button>
    )
  }

  return (
    // A disabled button gets no hover, so the reason sits on its wrapper.
    <span className="inline-flex" title={sendBlockedReason ?? undefined}>
      <button
        {...guarded.send}
        disabled={sendDisabled || preparing}
        aria-busy={preparing}
        aria-label={
          sendBlockedReason ? t('Send ({reason})', { reason: sendBlockedReason }) : t('Send')
        }
        className={clsx(
          hero ? 'w-8 h-8 rounded-full' : 'w-7 h-7 rounded-md',
          'flex items-center justify-center transition-colors',
          sendDisabled
            ? 'text-tertiary'
            : 'bg-action-primary hover:bg-action-primary/90 text-inverse',
        )}
        title={sendBlockedReason ? undefined : t('Send')}
      >
        {preparing ? (
          <LoaderCircle className="w-4 h-4 animate-spin" />
        ) : (
          <ArrowUp className="w-4 h-4" strokeWidth={2.4} />
        )}
      </button>
    </span>
  )
}

/** The send controls, with the voice-input button before them while the composer can be edited. */
export function ComposerSendControls({
  voice,
  quickSend,
  ...props
}: Parameters<typeof SendControls>[0] & { voice?: ComposerVoiceScope; quickSend?: ReactNode }) {
  if ((!voice && !quickSend) || props.readOnly) return <SendControls {...props} />

  return (
    <div className="flex items-center gap-1">
      {quickSend}
      {voice && <ComposerVoice {...voice} hero={props.hero} onSend={props.onSubmit} />}
      <SendControls {...props} />
    </div>
  )
}

export function ComposerSecondaryControls({
  credentialSelector,
  bypassControl,
  runtimeControl,
  agentMenuOpen,
  setAgentMenuOpen,
  menuAnchor,
}: Pick<
  ComponentProps<typeof Composer>,
  'credentialSelector' | 'bypassControl' | 'runtimeControl'
> & {
  agentMenuOpen: boolean
  setAgentMenuOpen: (open: boolean) => void
  menuAnchor?: RefObject<HTMLElement | null>
}) {
  const runtime = runtimeControl?.statusOnly && !runtimeControl.value ? undefined : runtimeControl

  if (!credentialSelector && !bypassControl && !runtime) return null

  return (
    <ComposerTools>
      {window.__onde && !runtime?.movable ? (
        <NewWorkPlace places={window.__onde} />
      ) : runtime?.statusOnly ? (
        <ComposerRuntime control={runtime} />
      ) : runtime?.movable ? (
        <ComposerWhereItRuns
          control={runtime}
          agentMenuOpen={agentMenuOpen}
          setAgentMenuOpen={setAgentMenuOpen}
          menuAnchor={menuAnchor}
        />
      ) : (
        runtime && (
          <RuntimeSelector
            {...runtime}
            menuOpen={agentMenuOpen}
            onMenuOpenChange={setAgentMenuOpen}
            inComposer
          />
        )
      )}
      {credentialSelector && (
        <CredentialSelectorButton {...credentialSelector} hero={false} personalIdentity />
      )}
      {bypassControl && <BypassControlMenu bypassControl={bypassControl} hero={false} />}
    </ComposerTools>
  )
}
