import { useCallback, useEffect, useMemo, useState } from 'react'

import { ThemeProvider } from '../../hooks/ThemeProvider'
import { isWindows } from '../../lib/platform'
import { pcPanel } from './pc.ts'

import { NO_ACTIVITY } from './bar-view.ts'
import { desktopBridge } from './desktop-bridge.ts'
import { chromePageCopy } from '../../../shared/mexerica/skyberga-chrome-copy.ts'
import { sky, skyLanguage } from './copy.ts'
import { useNoDictation } from './dictation.ts'
import { HudErrorBoundary } from './HudErrorBoundary'
import { HudReply } from './HudReply'
import { SaveButton, SavedCard } from './saved/SavedCard'
import { SavedNames } from './saved/SavedNames'
import { useSaved } from './saved/useSaved.ts'
import { OpeningPill } from './OpeningPill'
import { SkybergaHudApp } from './SkybergaHudApp'
import { useResultLease } from './useStepResult.ts'

import type { NumbersAct } from './NumbersRow'
import type { PointAct } from './PointHelp'
import type { BarMove, BarProof, BarUpdate } from '../../../../../packages/skyberga/src/bar.ts'
import type { SkyKey } from './copy.ts'
import type { DesktopBridge, PanelReply } from './desktop-bridge.ts'
import type { SkybergaDictation, UseSkybergaDictation } from './dictation.ts'

type Notice = Extract<
  Parameters<Parameters<DesktopBridge['host']['onVoice']>[0]>[0],
  { type: 'notice' }
>['code']

const NOTICE: Partial<Record<Notice, SkyKey>> = {
  quick_screen_unreadable: 'I couldn’t read this screen.',
  quick_paused: 'Skyberga is paused. Resume before running commands.',
  quick_protected_app: 'This screen is protected. Do this part yourself, then ask me for the rest.',
  quick_not_allowed: 'Switch to Act mode to run this instant command.',
  quick_corner_disabled: 'The corner browser is off in Skyberga settings.',
  quick_not_repeated: 'Skyberga did not repeat that. Say or type the whole command.',
  quick_undone: 'I put the earlier text back. Clicks, sends and saved files stay as they are.',
  quick_undo_none:
    'I have no earlier text to put back here. I do not undo clicks, sends or saved files. If the app can, press ⌘Z.',
  quick_undo_changed:
    'That text is no longer as I left it, so I changed nothing. I do not undo clicks, sends or saved files.',
  quick_undo_unsure:
    'I tried to put the earlier text back, but could not confirm it. Check the screen: it may be in another field.',
  quick_setting_undone: 'I put the setting back as it was.',
  quick_setting_changed: 'That setting has changed since, so I left it as it is.',
  quick_setting_unsure: 'I tried to change it, but could not confirm it. Check it on your Mac.',
  quick_setting_for_now:
    'Done for now. This Mac goes between light and dark by itself, so it may change again later.',
  quick_setting_asks:
    'macOS is asking whether Mexerica may control System Events. Answer it yourself, then ask me again.',
  quick_setting_denied:
    'macOS did not let Mexerica change this. Allow System Events for Mexerica in System Settings › Privacy & Security › Automation, then ask again.',
  quick_point_first:
    'Skyberga could not tell what to click. Put the mouse over the button or link and ask again.',
  quick_find_term_not_written:
    'Find opened. Type the search term yourself; Skyberga did not write it.',
  request_too_long:
    'Your request went past 15 seconds, so Skyberga did not send it. Check the text in the box and send it yourself.',
  request_unsure:
    'Skyberga may not have heard all of it, so it did not send it. Check the text in the box and send it yourself.',
  request_missed: 'Skyberga heard its name but no request. Say “Skyberga” again and what you want.',
  yes_unconfirmed: 'To confirm, click the button or write “yes”.',
  voice_unavailable: 'Voice input is unavailable right now.',
  voice_local_unavailable: 'Voice input is unavailable right now.',
  voice_permission_denied:
    'Allow Mexerica to use the Microphone and Speech Recognition in System Settings › Privacy & Security, then try again.',
  voice_language_missing:
    'This Mac does not understand your language on its own yet. Add it in System Settings › Keyboard › Dictation, or turn off Voice on this Mac to use the voice from Settings › Voice.',
}
/** Not worth trying again as written: half of it was done, or the notice asks for other words. */
const DONE_WITH: ReadonlySet<Notice> = new Set([
  'quick_find_term_not_written',
  'quick_not_repeated',
  'quick_undone',
  'quick_undo_none',
  'quick_undo_changed',
  'quick_undo_unsure',
  'quick_setting_undone',
  'quick_setting_for_now',
  'quick_setting_changed',
  'quick_setting_unsure',
])
const noticeText = (code: Notice) =>
  code === 'page_cross_origin'
    ? chromePageCopy(skyLanguage()).frame
    : sky(
        NOTICE[code] ??
          'This instant command is not available on this device. Try asking Skyberga normally.',
      )

// The chat owns the microphone and the account. No general Desktop API in this partition.
const usePanelDictation: UseSkybergaDictation = ({ onText }) => {
  const [bridge] = useState(() => desktopBridge())
  const [kind, setKind] = useState<SkybergaDictation['phase']['kind']>('idle')

  useEffect(
    () =>
      bridge?.host.onVoice((update) => {
        if (update.type === 'phase') setKind(update.phase)
        else if (update.type === 'transcript') onText(update.text, { send: false })
        else if (update.type === 'question') onText(update.text, { send: false, pointing: true })
      }),
    [bridge, onText],
  )

  return {
    available: Boolean(bridge),
    phase: { kind },
    start: () => bridge?.host.request({ type: 'startVoice' }),
    stop: () => bridge?.host.request({ type: 'stopVoice' }),
    cancel: () => bridge?.host.request({ type: 'cancelVoice' }),
  }
}

// Voice input is not available on Windows or X11.
const useDictation = pcPanel ? useNoDictation : usePanelDictation

/** The page is loaded before there is a session. Main says whose conversation it is when one opens. */
export function DesktopHud() {
  const [bridge] = useState(() => desktopBridge())
  const [conversationId, setConversation] = useState<string | null>(null)

  useEffect(() => {
    let live = true

    void bridge?.host.context().then((id) => {
      if (live) setConversation(id)
    })

    return () => {
      live = false
    }
  }, [bridge])
  if (!bridge) return null

  return (
    <HudErrorBoundary onFail={() => bridge.host.request({ type: 'close' })}>
      <ThemeProvider isolated followAppAppearance>
        {conversationId ? (
          <SessionHud bridge={bridge} conversationId={conversationId} />
        ) : (
          // Only on the Mac is the page loaded before the click.
          !pcPanel && <OpeningPill onContentSize={bridge.resizeContent} />
        )}
      </ThemeProvider>
    </HudErrorBoundary>
  )
}

function SessionHud({ bridge, conversationId }: { bridge: DesktopBridge; conversationId: string }) {
  const [inkVisible, setInkVisible] = useState(false)
  const [quickNotice, setQuickNotice] = useState<string>()
  const [waiting, setWaiting] = useState(false)
  const [reply, setReply] = useState<PanelReply | null>(null)
  const result = useResultLease(conversationId)
  // Until main says so, a pause is not known to have reached everything.
  const [update, setUpdate] = useState<BarUpdate>({ ...NO_ACTIVITY, halt: 'stopping' })

  useEffect(() => {
    let initial = true
    const off = bridge.host.onBar?.((value) => {
      initial = false
      setUpdate(value)
      // How to confirm is about the question in view, and is over with it.
      if (!value.ending)
        setQuickNotice((now) => (now === noticeText('yes_unconfirmed') ? undefined : now))
    })

    void bridge.host.bar?.().then((now) => initial && now && setUpdate(now))

    return () => {
      initial = false
      off?.()
    }
  }, [bridge])
  const { state: saved, send: sendSaved } = useSaved(bridge.api.saved)
  const card = saved?.card ?? null
  const canSave = saved?.on === true && saved.now !== null && card === null
  const answered = reply?.status === 'done' && reply.text !== ''
  const thinking = reply?.status === 'working' && reply.text === ''
  const onProof = useCallback((proof: BarProof) => bridge.host.request(proof), [bridge])
  const bar = useMemo(
    () => ({
      update,
      thinking,
      onProof,
      onWatch: (request: import('../../../../../packages/skyberga/src/watch.ts').WatchRequest) =>
        bridge.host.request(request),
      onCarryOn: () => bridge.host.request({ type: 'carryOn' }),
      above: saved && <SavedNames state={saved} send={sendSaved} offer={!answered} />,
      onMove: (move: BarMove) => bridge.host.request({ type: 'bar', move }),
      onPoint:
        pcPanel && !(isWindows && update.point)
          ? undefined
          : (act: PointAct) => bridge.host.request({ type: 'point', act }),
      onNumbers: pcPanel
        ? undefined
        : (act: NumbersAct) => bridge.host.request({ type: 'numbers', act }),
      onNumberText: (text: string) =>
        bridge.host.sendText
          ? void bridge.host.sendText(text)
          : bridge.host.request({ type: 'send', text }),
    }),
    [bridge, update, onProof, saved, sendSaved, answered, thinking],
  )

  useEffect(() => bridge.host.onReply?.(setReply), [bridge])
  // A click leaves the keyboard with the app under the bar.
  useEffect(() => {
    const ask = ({ target }: Event) => {
      if (target instanceof Element && target.closest('input, [data-bar-say]'))
        bridge.host.request({ type: 'takeFocus' })
    }

    document.addEventListener('click', ask)

    return () => document.removeEventListener('click', ask)
  }, [bridge])
  useEffect(() => bridge.host.onInk?.(({ visible }) => setInkVisible(visible)), [bridge])

  useEffect(
    () =>
      bridge.host.onVoice((update) => {
        if (update.type === 'level') return
        if (update.type === 'notice') setQuickNotice(noticeText(update.code))
        else if (update.type === 'wake') setWaiting(update.on)
        // A transcript comes before the notice about it, so it may clear the one before.
        else if (update.type !== 'phase' || update.phase === 'recording') setQuickNotice(undefined)
      }),
    [bridge],
  )

  const { host, resizeContent, api } = bridge

  return (
    <SkybergaHudApp
      cornerStatus
      bar={bar}
      inkCount={inkVisible ? 1 : 0}
      onClearInk={() => host.request({ type: 'clearInk' })}
      api={api}
      conversationId={conversationId}
      theme="inherit"
      useDictation={useDictation}
      onContentSize={resizeContent}
      result={result}
      reply={
        card ? (
          <SavedCard
            card={card}
            send={sendSaved}
            onEdit={() => host.request({ type: 'settings', part: 'saved' })}
          />
        ) : (
          reply &&
          // The pill already says it is on it.
          !(thinking && reply.waiting === 0) && (
            <HudReply
              reply={reply}
              onClose={() => setReply(null)}
              action={canSave && <SaveButton send={sendSaved} />}
            />
          )
        )
      }
      localNotice={quickNotice ?? (waiting ? sky('Say “Skyberga” and what you want.') : undefined)}
      onSend={(text, back, about) => {
        setQuickNotice(undefined)
        if (!host.sendText) return host.request({ type: 'send', text, ...(about && { about }) })

        void host.sendText(text, about).then((result) => {
          if (!result) return
          setQuickNotice(noticeText(result))
          if (!DONE_WITH.has(result)) back()
        })
      }}
      onClose={() => host.request({ type: 'close' })}
      onReleaseFocus={() => host.request({ type: 'releaseFocus' })}
      onOpenLiveSettings={() => host.request({ type: 'settings', part: 'live' })}
      onOpenSettings={(part) => host.request({ type: 'settings', part })}
    />
  )
}
