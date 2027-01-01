import { useCallback, useEffect, useRef, useState } from 'react'

import { flushSync } from 'react-dom'

import { savedBarView } from './bar-saved.ts'
import { CropUnsent } from './CropUnsent'
import { HoldNotice } from './HoldNotice'
import { scopeOf } from './bridge.ts'
import { useHudVoice, useNoDictation } from './dictation.ts'
import { useContentSize, useHudSettings } from './hud-shell-hooks.ts'
import { HudPoint } from './HudPoint'
import { HudReplyArea } from './HudReply'
import { pcPanel } from './pc.ts'
import { PointAndAskCard } from './PointAndAskCard'
import { BarPoint } from './PointHelp'
import { canPoint } from './point-rules.ts'
import { resolveSkybergaPreloadApi } from './preload-adapter.ts'
import { CloseJob } from './JobResults'
import { useEndedJobs } from './useEndedJobs.ts'
import { SkybergaBar } from './SkybergaBar'
import { SkybergaHudView } from './SkybergaHud'
import { SkybergaUnavailable } from './SkybergaUnavailable'
import { useBarShape } from './useBarShape.ts'
import { useHudCrop } from './useHudCrop.ts'
import { useHudLive } from './useHudLive.ts'
import { useHudSession } from './useHudSession.ts'
import { useHudTheme } from './useHudTheme.ts'
import { useHudResult } from './useStepResult.ts'
import { usePointExtras } from './usePointExtras.ts'

import type { ReactNode } from 'react'
import type { StepResult } from '../../../shared/mexerica/skyberga-result.ts'
import type { BarWiring } from './PointHelp'
import type { UseSkybergaDictation } from './dictation.ts'
import type { HudAction } from './hud-copy.ts'
import type { SkybergaPreloadApi } from './preload-adapter.ts'
import type { SkybergaHudHandle } from './SkybergaHud'
import type { HudTheme } from './useHudTheme.ts'

export type SkybergaHudAppProps = {
  /** Left out, it is read from `window.mexericaSkyberga`. Null means this window has none. */
  api?: SkybergaPreloadApi | null
  /** The conversation a session started from this panel belongs to. */
  conversationId: string
  /** Ask main for a session when the panel opens and there is none. Off by default. */
  autoStart?: boolean
  /** What was written goes to the conversation; `back` returns it to the box when nothing was done. */
  onSend: (text: string, back: () => void) => void
  /** Hide the panel. */
  onClose: () => void
  /** Open Settings › Skyberga at the Jev source or at the protected apps. */
  onOpenSettings: (part: 'jev' | 'protectedApps') => void
  /** Open Settings › Skyberga at Live mode. Left out, Settings opens at the Jev source. */
  onOpenLiveSettings?: () => void
  /** Esc in the composer: hand the keyboard back to the app underneath. */
  onReleaseFocus?: () => void
  /** The app's dictation hook (`useVoiceDictation`). It must be the same function every render. */
  useDictation?: UseSkybergaDictation
  theme?: HudTheme
  /** The size the panel needs, in points, whenever it changes: the window should follow it. */
  onContentSize?: (size: { width: number; height: number }) => void
  now?: () => number
  cornerStatus?: boolean
  inkCount?: number
  onClearInk?: () => void
  localNotice?: string
  result?: StepResult | null
  /** The answer to the last request, under the bar. */
  reply?: ReactNode
  /** Draws the panel as the bar at the top of the screen. Left out, it is the panel alone. */
  bar?: BarWiring
}

type ShellProps = Omit<SkybergaHudAppProps, 'api'> & { api: SkybergaPreloadApi }

function HudShell({ api, conversationId, autoStart, now = Date.now, bar, ...props }: ShellProps) {
  const { onSend, onOpenSettings, useDictation = useNoDictation } = props
  const hud = useHudSession(api.session, conversationId, autoStart)
  const { snapshot } = hud
  const [draft, setDraft] = useState('')
  const [dictated, setDictated] = useState(0)
  const [focusAsked, setFocusAsked] = useState(0)
  const handle = useRef<SkybergaHudHandle>(null)
  const cropRef = useRef<HTMLDivElement>(null)
  const root = useContentSize(props.onContentSize)
  const settings = useHudSettings(api, focusAsked)
  const theme = useHudTheme(props.theme)
  // Nothing typed since is ever written over.
  const send = (text: string) => onSend(text, () => setDraft((kept) => (kept.trim() ? kept : text)))
  const crop = useHudCrop({ api, hud, now, onSend: send, setDraft })
  const { selection, preview } = crop
  const scene = snapshot
    ? `${snapshot.sessionId}/${String(snapshot.generation)}/${snapshot.state}`
    : ''
  // What was said while pointing, kept for the crop on the page when it arrived.
  const [asked, setAsked] = useState<{ of: string; text: string } | null>(null)
  const cropNow = useRef<string | null>(null)

  useEffect(() => {
    cropNow.current = selection?.selectionId ?? null
  }, [selection])
  const dictation = useDictation({
    // Main sends what was heard to the end. What arrives here waits in a box for the person.
    onText: useCallback(
      (text: string, options?: { pointing?: boolean }) => {
        const said = text.trim()

        if (!said) return
        if (options?.pointing && cropNow.current) setAsked({ of: cropNow.current, text: said })
        else {
          setDraft((kept) => (kept.trim() ? `${kept.trimEnd()} ${said}` : said))
          setDictated((count) => count + 1)
        }
      },
      [setDraft],
    ),
  })
  const voice = useHudVoice(dictation, scene)
  const point = usePointExtras(api, snapshot)
  const live = useHudLive({
    feed: pcPanel && !settings.windowsLive ? undefined : api.live,
    session: snapshot,
    settings: settings.live,
    actAllowed: settings.actAllowed,
    enterAct: async () => {
      const reply = await hud.scoped((scope) => ({ ...scope, type: 'setMode', mode: 'act' }))

      return reply?.ok ? scopeOf(reply.snapshot) : null
    },
    onOpenSettings: props.onOpenLiveSettings ?? (() => onOpenSettings('jev')),
    now,
  })

  const result = useHudResult(props.result, snapshot, crop.sending)
  const job = useEndedJobs(bar?.update, snapshot?.sessionId ?? null, result.hides)
  const barState = savedBarView({
    snapshot,
    refused: hud.refused,
    live,
    recording: voice?.recording,
    update: job.update,
    kept: job.kept,
    sending: crop.sending,
  })
  const pointable = bar !== undefined && canPoint(bar, snapshot?.state)
  const { open, small, setOpen, hover } = useBarShape(
    barState.attention || Boolean(props.localNotice) || crop.unsent,
    `${snapshot?.state === 'paused_human' ? 'paused' : ''}/${String(bar?.update.home)}/${barState.results.map(({ text }) => text).join()}`,
    dictated,
    pointable,
  )

  // Main asks for the keyboard and names the place. `approval` lands on the approval card and
  // starts its 250 ms again, or does nothing when there is no card. `composer` lands on the
  // place to write: the question of the crop being checked, or else the composer. Neither ever
  // lands on the other's place.
  useEffect(
    () =>
      api.onFocusRequest((target) => {
        const question = target === 'composer' ? cropRef.current?.querySelector('input') : null

        // The place to write is only on the page while the bar is open.
        if (bar && target === 'composer' && !question) flushSync(() => setOpen(true))
        if (question) question.focus()
        else handle.current?.focus(target)
        setFocusAsked((count) => count + 1)
      }),
    [api, bar, setOpen],
  )

  // One Stop for everything: Live goes off the air first, then the session ends.
  function stop() {
    if (live?.entry.on) live.onEnd()
    hud.stop()
  }

  function onAction(action: HudAction) {
    if (action === 'retry') {
      // With no session there is nothing to retry but the start itself.
      if (snapshot) hud.resume()
      else void hud.start()
    } else if (action === 'dismiss') hud.resume()
    else if (action === 'protectedApps') onOpenSettings('protectedApps')
    else if (action === 'openSettings' || action === 'testKey') onOpenSettings('jev')
  }

  const view = (
    <SkybergaHudView
      cornerStatus={props.cornerStatus}
      inkCount={props.inkCount}
      onClearInk={props.onClearInk}
      snapshot={snapshot}
      refused={hud.refused}
      resuming={hud.resuming}
      shortcuts={settings.shortcuts}
      actAllowed={settings.actAllowed}
      voice={voice}
      draft={draft}
      onDraftChange={setDraft}
      now={now}
      handle={handle}
      fill
      inBar={bar && { open, small, above: bar.above }}
      live={live}
      onStop={stop}
      onClose={props.onClose}
      onResume={hud.resume}
      onModeChange={hud.setMode}
      onApproval={hud.answerApproval}
      onSend={(text) => {
        crop.forgetUnsent()
        send(text)
      }}
      onAction={onAction}
      onReleaseFocus={() => {
        setOpen(false)
        props.onReleaseFocus?.()
      }}
    />
  )

  return (
    <div
      ref={root}
      {...(bar && hover)}
      data-skyberga-hud
      data-theme={theme ?? undefined}
      className={
        bar
          ? 'flex w-max flex-col items-stretch gap-2'
          : 'flex max-h-screen w-full max-w-[444px] flex-col items-stretch gap-2 overflow-y-auto overflow-x-hidden'
      }
    >
      {bar && (
        <SkybergaBar
          view={barState}
          small={small}
          open={open}
          frame={bar.update}
          resuming={hud.resuming}
          onPause={hud.pause}
          onResume={(bar.update.saved?.yours && bar.onCarryOn) || hud.resume}
          onEnd={barState.end === 'stop' ? stop : props.onClose}
          onOpen={setOpen}
          onMove={bar.onMove}
          onPoint={pointable ? () => bar.onPoint?.('start') : undefined}
        >
          {!small && (
            <BarPoint {...bar} state={snapshot?.state} shortcut={settings.shortcuts?.pointAndAsk} />
          )}
          {barState.toClose && !result.dismiss && <CloseJob onClose={job.close} />}
          {barState.ending && bar.onProof && (
            <HoldNotice ending={barState.ending} answer={bar.onProof} />
          )}
          {view}
        </SkybergaBar>
      )}
      {selection && (
        <div ref={cropRef} className="min-w-0">
          <PointAndAskCard
            selection={selection}
            initialText={asked?.of === selection.selectionId ? asked.text : undefined}
            previewSrc={preview.src}
            previewFailed={preview.failed}
            now={now}
            onSend={(message) => void crop.answer(message)}
            onDiscard={crop.discard}
            onExpire={() => preview.drop(selection.selectionId)}
            pins={point.pins}
          />
        </div>
      )}
      <HudPoint point={point} standalone={!selection} now={now} />
      <HudReplyArea sending={crop.sending} reply={props.reply} result={result} />
      {props.localNotice && (
        <p role="status" className="rounded-xl bg-surface p-3 text-[12px] text-main">
          {props.localNotice}
        </p>
      )}
      {crop.unsent && <CropUnsent kept={crop.unsentWords !== null && draft === crop.unsentWords} />}
      {!bar && view}
    </div>
  )
}

/**
 * The floating panel as the window runs it: on the preload API, with the crop preview, the
 * keyboard when main asks for it, and push to talk. Without the API it says Skyberga is not
 * available and shows nothing else.
 */
export function SkybergaHudApp({ api, ...props }: SkybergaHudAppProps) {
  // Read once: a window either was given the API when it loaded, or it was not.
  const [resolved] = useState(() => (api === undefined ? resolveSkybergaPreloadApi() : api))
  const live = api === undefined ? resolved : api

  if (!live) return <SkybergaUnavailable onClose={props.onClose} />

  return <HudShell {...props} api={live} />
}
