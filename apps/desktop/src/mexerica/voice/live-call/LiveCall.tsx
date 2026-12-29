import clsx from 'clsx'
import { AudioWaveform, PhoneOff } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { locale, t } from '../../../i18n'
import { liveCallErrorText } from '../live-call-errors'
import { useOwnVoiceBot } from '../own-voice-bots'
import {
  liveCallBlocker,
  liveCallProviders,
  pickedProvider,
  pickedSilence,
  savedLiveCallPicks,
} from '../realtime-contract'
import { useVoiceCapabilities, useVoiceKeysQuery } from '../use-voice'
import { readBotArea, useBotArea } from '../use-bot-voice-areas'

import { COMPOSER_MARK, composerSession } from './composerSession'
import { callWithGeminiBot } from './gemini-bot'
import { callWithGeminiTerms } from './gemini-terms'
import { GeminiBotDialog } from './GeminiBot'
import { GeminiTermsDialog } from './GeminiTerms'
import { LiveCallBar } from './LiveCallBar'
import { liveCalls, useLiveCallState } from './store'

import type { Tab } from '../../../components/agent/panel/model'
import type { RelayCallRequest } from '../relay-contract'
import type { RefObject } from 'react'

/** The conversations shown with a composer that may call: a composer finds its own by the page. */
const callable = new Map<string, string>()
const scopeListeners = new Set<() => void>()
const scopesChanged = () => {
  for (const listener of scopeListeners) listener()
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
  const start = () => liveCalls.start(request, callable.get(request.sessionId))

  if (request.provider !== 'google') return start()
  callWithGeminiTerms(
    request.sessionId,
    () => void callWithGeminiBot(request.sessionId, start),
    () => toast.error(liveCallErrorText('voice_relay_upgrade')),
  ).catch((error: unknown) =>
    toast.apiError(t('The call could not start'), error, {
      fallback: liveCallErrorText(undefined),
    }),
  )
}

/**
 * The open conversation as a live call sees it. Sits beside the composer: the call bar shows
 * above it while the calling conversation is visible.
 */
export function MexericaLiveCall({ tab, panel }: { tab: Tab | null; panel: { visible: boolean } }) {
  const userId = useCurrentUser()?.id ?? ''
  const sessionId = tab?.sessionId ?? ''
  const canWrite = Boolean(tab && !tab.readOnly && !tab.foreign)
  const title = tab?.title ?? ''
  const { visible } = panel

  useEffect(() => {
    if (!sessionId || !canWrite || !visible) return
    callable.set(sessionId, title)
    scopesChanged()

    return () => {
      callable.delete(sessionId)
      scopesChanged()
    }
  }, [sessionId, canWrite, title, visible])

  return (
    <div {...{ [COMPOSER_MARK]: sessionId }}>
      {sessionId && visible && <LiveCallBar sessionId={sessionId} place={placeCall} />}
      {sessionId && <GeminiTermsDialog sessionId={sessionId} userId={userId} />}
      {sessionId && <GeminiBotDialog sessionId={sessionId} userId={userId} />}
    </div>
  )
}

/** Keep the original destination and the microphone controls visible during navigation. */
export function LiveCallAwayFromConversation() {
  const state = useLiveCallState()
  const sessionId = state?.sessionId
  const visible = useSyncExternalStore(
    (listener) => {
      scopeListeners.add(listener)

      return () => scopeListeners.delete(listener)
    },
    () => sessionId !== undefined && callable.has(sessionId),
    () => false,
  )

  useEffect(() => () => liveCalls.end(), [])

  if (!sessionId || visible) return null

  return (
    <div className="pointer-events-none absolute inset-x-3 top-3 z-40 flex justify-center">
      <div className="pointer-events-auto w-full max-w-md">
        <LiveCallBar sessionId={sessionId} place={placeCall} />
      </div>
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
  const voice = useVoiceCapabilities(userId, teamId)
  const owned = useOwnVoiceBot(
    userId,
    teamId ?? '',
    sessionId ?? '',
    Boolean(voice?.botVoiceAreas && sessionId),
  )
  const area = useBotArea(userId, teamId ?? '', 'live', sessionId ?? '', owned === true).data
  const keysQuery = useVoiceKeysQuery(userId, Boolean(voice?.relay))
  const keys = keysQuery.data
  const state = useLiveCallState()
  const [switchTo, confirmSwitch] = useState<string>()
  const providers = liveCallProviders(voice, keys)
  const blocked = liveCallBlocker(voice, keys)

  if (!sessionId || !voice) return null
  const inCall = state?.sessionId === sessionId && state.phase !== 'ended'
  const otherCall = state && !inCall && state.phase !== 'ended'

  if (!inCall && (owned === undefined || (owned && area?.value.enabled !== true))) return null

  const call = async () => {
    if (blocked === 'keys-unread') {
      keysUnread(keysQuery)

      return
    }
    if (blocked) {
      toast.info(t('Live voice'), BLOCKED[blocked]())

      return
    }
    const picks = savedLiveCallPicks(userId)
    const selected =
      owned && teamId ? (await readBotArea(userId, teamId, 'live', sessionId)).value : undefined

    if (selected?.enabled === false) return
    if (selected?.choice) {
      const { provider, model, voice: pickedVoice } = selected.choice

      if (!providers.includes(provider)) {
        toast.info(t('Live voice'), BLOCKED.key())

        return
      }

      placeCall({
        sessionId,
        teamId,
        provider,
        model,
        voice: pickedVoice,
        language: locale,
        useBotSettings: true,
      })

      return
    }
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
      ...(selected && { useBotSettings: true }),
    })
  }

  const run = () =>
    void call().catch((error: unknown) =>
      toast.apiError(t('The call could not start'), error, {
        fallback: liveCallErrorText(undefined),
      }),
    )

  return (
    <>
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (inCall) liveCalls.end(sessionId)
        else if (otherCall) confirmSwitch(sessionId)
        else run()
      }}
      className={clsx(
        hero ? 'h-8 w-8' : 'h-7 w-7',
        'flex items-center justify-center rounded-full transition-colors',
        inCall
          ? 'text-error hover:bg-state-hover'
          : blocked
            ? 'text-secondary hover:bg-state-hover hover:text-main'
            : 'bg-action-primary text-inverse hover:bg-action-primary/90',
      )}
      title={inCall ? t('Hang up') : blocked ? t('Live voice') : t('Call the Bot')}
      aria-label={inCall ? t('Hang up') : blocked ? t('Live voice') : t('Call the Bot')}
    >
      {inCall ? <PhoneOff className="h-4 w-4" /> : <AudioWaveform className="h-4 w-4" />}
    </button>
    {switchTo === sessionId && (
      <Modal open title={t('Switch the call?')} onClose={() => confirmSwitch(undefined)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => confirmSwitch(undefined)}>{t('Cancel')}</Button>
            <Button onClick={() => { confirmSwitch(undefined); run() }}>{t('Call the Bot')}</Button>
          </div>
        }>
        <div className="space-y-1 text-sm">
          {state?.destination && <p>{t('From')} · {state.destination}</p>}
          <p>{t('To')} · {callable.get(sessionId)}</p>
        </div>
      </Modal>
    )}
    </>
  )
}
