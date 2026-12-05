import clsx from 'clsx'
import { Loader2, Mic, MicOff, Phone, PhoneOff } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'

import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { locale, t } from '../../../i18n'
import { runtimeIsExecuting } from '../../../lib/runtimeExecution'
import { pickedProvider, liveCallProviders, savedLiveCallPicks } from '../realtime-contract'
import { useVoiceCapabilities, useVoiceKeys } from '../use-voice'

import { endCallWithPanel } from './panel'
import { liveCalls, useLiveCallState } from './store'

import type { Tab } from '../../../components/agent/panel/model'
import type { CallBridge } from './operator'
import type { CallState } from './call'
import type { PanelViewCtx } from '../../../components/agent/panel/ctx'
import type { RefObject } from 'react'

type LiveCallScope = { sessionId: string; canWrite: boolean; bridge: CallBridge }

/** The conversations shown with a composer, by session; a composer finds its own by the page. */
const scopes = new Map<string, LiveCallScope>()
const scopeListeners = new Set<() => void>()
const scopesChanged = () => {
  for (const listener of scopeListeners) listener()
}
const MARK = 'data-mexerica-live-call'

/** The conversation of the composer holding `editor`: the nearest one marked around it. */
function composerSession(editor: HTMLElement | null): string | null {
  let el = editor?.parentElement ?? null

  while (el && !el.querySelector(`:scope > [${MARK}]`)) el = el.parentElement

  return el?.querySelector(`:scope > [${MARK}]`)?.getAttribute(MARK) || null
}

/** The conversation of the composer holding `editor`: the nearest one marked around it. */
function useComposerScope(editor: RefObject<HTMLElement | null>): LiveCallScope | null {
  const sessionId = useSyncExternalStore(
    (listener) => {
      scopeListeners.add(listener)
      // The editor is in the page only once mounted: look again then.
      queueMicrotask(listener)

      return () => scopeListeners.delete(listener)
    },
    () => composerSession(editor.current),
  )

  return sessionId ? (scopes.get(sessionId) ?? null) : null
}

/**
 * The open conversation as a live call sees it: what it says, whether the Bot works, how to send
 * and how to allow a card once. Sits beside the composer: the call bar shows above it, and the
 * call ends when another conversation is shown.
 */
export function MexericaLiveCall({
  tab,
  panel,
}: {
  tab: Tab | null
  panel: Pick<PanelViewCtx, 'sendInActive' | 'authorizationContextValue' | 'visible'>
}) {
  const latest = useRef({ tab, panel })

  useLayoutEffect(() => {
    latest.current = { tab, panel }
  })
  const sessionId = tab?.sessionId ?? ''
  const canWrite = Boolean(tab && !tab.readOnly && !tab.foreign)
  const scope = useMemo<LiveCallScope | null>(
    () =>
      sessionId
        ? {
            sessionId,
            canWrite,
            bridge: {
              conversation: () => {
                const shown = latest.current.tab

                return {
                  messages: shown?.messages ?? [],
                  working: Boolean(
                    shown && (shown.streaming || runtimeIsExecuting(shown.runtimeState)),
                  ),
                  canWrite: Boolean(shown && !shown.readOnly && !shown.foreign),
                }
              },
              send: (text) => latest.current.panel.sendInActive(text, []),
              allowOnce: (card) =>
                latest.current.panel.authorizationContextValue.decide(card, 'once'),
            },
          }
        : null,
    [sessionId, canWrite],
  )

  useEffect(() => {
    if (!scope) return
    scopes.set(scope.sessionId, scope)
    scopesChanged()

    return () => {
      if (scopes.get(scope.sessionId) === scope) scopes.delete(scope.sessionId)
      scopesChanged()
    }
  }, [scope])
  useEffect(() => {
    if (sessionId) liveCalls.conversationChanged(sessionId)
  }, [sessionId, tab])
  // Another conversation shown, or the chat closed: the call to this one ends.
  useEffect(() => () => liveCalls.end(sessionId), [sessionId])
  // A closed side panel stays mounted with its bar out of sight: the call ends with it.
  const { visible } = panel

  useEffect(
    () => endCallWithPanel({ visible }, sessionId, (id) => liveCalls.end(id)),
    [visible, sessionId],
  )

  return <div {...{ [MARK]: sessionId }}>{sessionId && <LiveCallBar sessionId={sessionId} />}</div>
}

function phaseText(state: CallState) {
  switch (state.phase) {
    case 'connecting':
      return t('Connecting…')
    case 'listening':
      return state.botWorking ? t('The Bot is working…') : t('Listening')
    case 'speaking':
      return t('Speaking')
    case 'ending':
      return t('Ending the call…')
    case 'ended':
    case 'failed':
      return t('Call ended')
  }
}

function endedText(because: NonNullable<CallState['endedBecause']>) {
  switch (because) {
    case 'limit':
      return t('The call reached its time limit.')
    case 'silence':
      return t('The call ended after a long silence.')
    case 'dropped':
      return t('The connection to the voice provider dropped.')
    case 'failed':
      return t('The call could not start.')
  }
}

/** The call in progress: what it is doing, mute and hang up. */
function LiveCallBar({ sessionId }: { sessionId: string }) {
  const state = useLiveCallState()
  const mine = state?.sessionId === sessionId ? state : null
  const over = mine?.phase === 'ended' || mine?.phase === 'failed'

  useEffect(() => {
    if (!mine || !over) return
    if (mine.error)
      toast.apiError(t('The call ended'), mine.error, { fallback: endedText('failed') })
    else if (mine.endedBecause) toast.info(t('The call ended'), endedText(mine.endedBecause))
    liveCalls.dismiss()
  }, [mine, over])

  if (!mine || over) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="surface-raised mb-2 flex items-center gap-2 rounded-xl bg-agentCanvas px-3 py-2"
    >
      <span
        className={clsx(
          'flex h-7 w-7 items-center justify-center rounded-full',
          mine.phase === 'speaking' ? 'bg-action-primary text-white' : 'bg-state-hover text-main',
        )}
      >
        {mine.phase === 'connecting' ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Phone className="h-4 w-4" />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-[13px] text-main">{phaseText(mine)}</span>
      <button
        type="button"
        onClick={() => liveCalls.setMuted(!mine.muted)}
        className="flex h-7 w-7 items-center justify-center rounded-md text-secondary hover:bg-state-hover hover:text-main"
        title={mine.muted ? t('Unmute') : t('Mute')}
        aria-label={mine.muted ? t('Unmute') : t('Mute')}
        aria-pressed={mine.muted}
      >
        {mine.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={() => liveCalls.end(sessionId)}
        className="flex h-7 w-7 items-center justify-center rounded-md text-error hover:bg-state-hover"
        title={t('Hang up')}
        aria-label={t('Hang up')}
      >
        <PhoneOff className="h-4 w-4" />
      </button>
    </div>
  )
}

/** The phone button beside the microphone: a live call with the Bot of this conversation. */
export function LiveCallButton({
  hero,
  editor,
}: {
  hero: boolean
  editor: RefObject<HTMLElement | null>
}) {
  const scope = useComposerScope(editor)
  const userId = useCurrentUser()?.id ?? ''
  const voice = useVoiceCapabilities(userId)
  const keys = useVoiceKeys(userId, Boolean(voice?.call.includes('realtime')))
  const state = useLiveCallState()
  const providers = liveCallProviders(voice, keys)

  if (!scope?.canWrite || providers.length === 0) return null
  const inCall =
    state?.sessionId === scope.sessionId && state.phase !== 'ended' && state.phase !== 'failed'

  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (inCall) {
          liveCalls.end(scope.sessionId)

          return
        }
        const picks = savedLiveCallPicks(userId)
        const provider = pickedProvider(providers, picks)

        if (!provider) return
        liveCalls.start({
          sessionId: scope.sessionId,
          provider,
          choice: provider === picks.provider ? { model: picks.model, voice: picks.voice } : {},
          language: locale,
          bridge: scope.bridge,
        })
      }}
      className={clsx(
        hero ? 'h-8 w-8 rounded-full' : 'h-7 w-7 rounded-md',
        'flex items-center justify-center transition-colors',
        inCall
          ? 'text-error hover:bg-state-hover'
          : 'text-secondary hover:bg-state-hover hover:text-main',
      )}
      title={inCall ? t('Hang up') : t('Call the Bot')}
      aria-label={inCall ? t('Hang up') : t('Call the Bot')}
    >
      {inCall ? <PhoneOff className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
    </button>
  )
}
