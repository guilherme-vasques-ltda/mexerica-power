import clsx from 'clsx'
import { AudioWaveform, Loader2, Mic, MicOff, Phone, PhoneOff } from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'

import { parseAtlasError } from '../../../api/errors'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { locale, t } from '../../../i18n'
import { liveCallErrorText } from '../live-call-errors'
import {
  liveCallBlocker,
  liveCallProviders,
  pickedProvider,
  pickedSilence,
  savedLiveCallPicks,
} from '../realtime-contract'
import { useVoiceCapabilities, useVoiceKeysQuery } from '../use-voice'

import { callWithGeminiBot } from './gemini-bot'
import { callWithGeminiTerms } from './gemini-terms'
import { GeminiBotDialog } from './GeminiBot'
import { GeminiTermsDialog } from './GeminiTerms'
import { endedText, endingText } from './notices'
import { endCallWithPanel } from './panel'
import { liveCalls, useLiveCallState } from './store'

import type { Tab } from '../../../components/agent/panel/model'
import type { RelayCallRequest } from '../relay-contract'
import type { CallState } from './call'
import type { RefObject } from 'react'

/** The conversations shown with a composer that may call: a composer finds its own by the page. */
const callable = new Set<string>()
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

function useComposerSession(editor: RefObject<HTMLElement | null>): string | null {
  const sessionId = useSyncExternalStore(
    (listener) => {
      scopeListeners.add(listener)
      // The editor is in the page only once mounted: look again then.
      queueMicrotask(listener)

      return () => scopeListeners.delete(listener)
    },
    () => composerSession(editor.current),
    () => null,
  )

  return sessionId && callable.has(sessionId) ? sessionId : null
}

/**
 * Opens a call. For Gemini, after Google's terms and then, once, after the person says whether the
 * call may reach their Bot.
 */
function placeCall(request: RelayCallRequest) {
  if (request.provider !== 'google') return liveCalls.start(request)
  callWithGeminiTerms(
    request.sessionId,
    () => void callWithGeminiBot(request.sessionId, () => liveCalls.start(request)),
    () => toast.error(liveCallErrorText('voice_relay_upgrade')),
  ).catch((error: unknown) =>
    toast.apiError(t('The call could not start'), error, {
      fallback: liveCallErrorText(undefined),
    }),
  )
}

/**
 * The open conversation as a live call sees it. Sits beside the composer: the call bar shows
 * above it, and the call ends when another conversation is shown or the panel closes.
 */
export function MexericaLiveCall({ tab, panel }: { tab: Tab | null; panel: { visible: boolean } }) {
  const userId = useCurrentUser()?.id ?? ''
  const sessionId = tab?.sessionId ?? ''
  const canWrite = Boolean(tab && !tab.readOnly && !tab.foreign)

  useEffect(() => {
    if (!sessionId || !canWrite) return
    callable.add(sessionId)
    scopesChanged()

    return () => {
      callable.delete(sessionId)
      scopesChanged()
    }
  }, [sessionId, canWrite])
  // Another conversation shown, or the chat closed: the call to this one ends.
  useEffect(() => () => liveCalls.end(sessionId), [sessionId])
  // A closed side panel stays mounted with its bar out of sight: the call ends with it.
  const { visible } = panel

  useEffect(
    () => endCallWithPanel({ visible }, sessionId, (id) => liveCalls.end(id)),
    [visible, sessionId],
  )

  return (
    <div {...{ [MARK]: sessionId }}>
      {sessionId && <LiveCallBar sessionId={sessionId} />}
      {sessionId && <GeminiTermsDialog sessionId={sessionId} userId={userId} />}
      {sessionId && <GeminiBotDialog sessionId={sessionId} userId={userId} />}
    </div>
  )
}

function statusText(state: CallState) {
  if (state.ending) return endingText(state.ending.reason, state.ending.inSeconds)
  if (state.phase === 'connecting') return t('Connecting…')
  if (state.card) return t('The Bot is asking for your approval. See it in the app.')

  return t('On a call with the Bot')
}

/** How a call that ended is told: the terms asked again, a refusal by its code, or the reason. */
function tellEnded(state: CallState) {
  const code = state.error === undefined ? undefined : parseAtlasError(state.error).code

  if (code === 'voice_gemini_terms_required' || code === 'voice_gemini_terms_changed') {
    const again = liveCalls.lastRequest()

    if (again) placeCall(again)
  } else if (state.error !== undefined)
    toast.apiError(t('The call could not start'), state.error, {
      fallback: liveCallErrorText(undefined),
    })
  else if (state.ended && state.ended !== 'hangup')
    toast.info(t('The call ended'), endedText(state.ended))
}

/** The call in progress: what it is doing, mute and hang up. */
function LiveCallBar({ sessionId }: { sessionId: string }) {
  const state = useLiveCallState()
  const mine = state?.sessionId === sessionId ? state : null
  const over = mine?.phase === 'ended'

  useEffect(() => {
    if (!mine || !over) return
    tellEnded(mine)
    liveCalls.dismiss()
  }, [mine, over])

  if (!mine || over) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="surface-raised mb-2 flex items-center gap-2 rounded-xl bg-agentCanvas px-3 py-2"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-state-hover text-main">
        {mine.phase === 'connecting' ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Phone className="h-4 w-4" />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-[13px] text-main">{statusText(mine)}</span>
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

/** What is missing before a live call, in one plain sentence. */
const BLOCKED = {
  off: () => t('Live voice is not available on this server.'),
  key: () => t('To talk live, save an OpenAI or Google key in Settings > Voice.'),
}

/** Saved keys not read yet: still loading, or the read failed and is asked again. */
function keysUnread(query: { isError: boolean; refetch: () => unknown }) {
  if (!query.isError) {
    toast.info(t('Live voice'), t('Loading your saved keys…'))

    return
  }
  toast.error(t('Could not load your saved keys.'))
  void query.refetch()
}

/**
 * The live voice button beside the microphone: a live call with the Bot of this conversation.
 * Shown whenever voice is on; while a call cannot start yet, a click says what is missing.
 */
export function LiveCallButton({
  hero,
  editor,
  teamId,
}: {
  hero: boolean
  editor: RefObject<HTMLElement | null>
  teamId?: string
}) {
  const sessionId = useComposerSession(editor)
  const userId = useCurrentUser()?.id ?? ''
  const voice = useVoiceCapabilities(userId)
  const keysQuery = useVoiceKeysQuery(userId, Boolean(voice?.relay))
  const keys = keysQuery.data
  const state = useLiveCallState()
  const providers = liveCallProviders(voice, keys)
  const blocked = liveCallBlocker(voice, keys)

  if (!sessionId || !voice) return null
  const inCall = state?.sessionId === sessionId && state.phase !== 'ended'
  const call = () => {
    if (blocked === 'keys-unread') {
      keysUnread(keysQuery)

      return
    }
    if (blocked) {
      toast.info(t('Live voice'), BLOCKED[blocked]())

      return
    }
    const picks = savedLiveCallPicks(userId)
    const provider = pickedProvider(providers, picks)

    if (!provider) return
    const same = provider === picks.provider
    const silenceSeconds = pickedSilence(voice?.relay?.silenceChoices, picks)

    placeCall({
      sessionId,
      teamId,
      provider,
      language: locale,
      ...(same && picks.model ? { model: picks.model } : {}),
      ...(same && picks.voice ? { voice: picks.voice } : {}),
      ...(silenceSeconds ? { silenceSeconds } : {}),
    })
  }

  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => (inCall ? liveCalls.end(sessionId) : call())}
      className={clsx(
        hero ? 'h-8 w-8' : 'h-7 w-7',
        'flex items-center justify-center rounded-full transition-colors',
        inCall
          ? 'text-error hover:bg-state-hover'
          : blocked
            ? 'bg-action-primary/30 text-inverse hover:bg-action-primary/60'
            : 'bg-action-primary text-inverse hover:bg-action-primary/90',
      )}
      title={inCall ? t('Hang up') : blocked ? t('Live voice') : t('Call the Bot')}
      aria-label={inCall ? t('Hang up') : blocked ? t('Live voice') : t('Call the Bot')}
    >
      {inCall ? <PhoneOff className="h-4 w-4" /> : <AudioWaveform className="h-4 w-4" />}
    </button>
  )
}
