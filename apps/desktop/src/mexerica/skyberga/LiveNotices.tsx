import clsx from 'clsx'
import { AudioLines, Hand, Settings, TriangleAlert } from 'lucide-react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'
import { COMES_BACK } from './live-view.ts'

import type { SkyKey } from './copy.ts'
import type { LiveAction } from './live-view.ts'
import type { HudLive } from './useHudLive.ts'
import type { ReactNode } from 'react'

const ACTIONS: Record<LiveAction, SkyKey> = {
  continue: 'Continue Live',
  unmute: 'Unmute microphone',
  raiseCap: 'Allow {more} more',
  openSettings: 'Open Settings',
  openScreenSettings: 'Open Screen Recording',
  openMicSettings: 'Open microphone permission',
  openSoundSettings: 'Open Sound settings',
  end: 'End Live',
}

function Box({
  tone,
  kind,
  role,
  label,
  icon: Icon,
  children,
}: {
  tone: 'warning' | 'danger' | 'plain'
  kind: string
  role: 'alert' | 'group'
  label?: string
  icon: typeof Hand
  children: ReactNode
}) {
  return (
    <div
      role={role}
      aria-label={label}
      data-live-notice={kind}
      className={clsx(
        'mx-3 mt-3 rounded-xl border p-3',
        tone === 'warning' && 'border-status-warning/40 bg-status-warning/10',
        tone === 'danger' && 'border-status-danger/40 bg-status-danger/10',
        tone === 'plain' && 'border-line-control bg-surface-sunken',
      )}
    >
      <div className="flex gap-2">
        <Icon
          aria-hidden
          size={15}
          className={clsx(
            'mt-0.5 shrink-0',
            tone === 'warning' && 'text-status-warning',
            tone === 'danger' && 'text-status-danger',
            tone === 'plain' && 'text-status-attention',
          )}
        />
        <div className="min-w-0 flex-1 space-y-1 text-[12px] leading-[17px] text-secondary">
          {children}
        </div>
      </div>
    </div>
  )
}

const Title = ({ children }: { children: ReactNode }) => (
  <p className="text-[12.5px] font-bold text-main">{children}</p>
)
const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap gap-2 pt-1.5">{children}</div>
)

/**
 * A pause of Live, with main's own reason. Microphone and screen are paused, and that is said
 * every time. It also says what brings Live back: a click here, or the session going on.
 */
export function LivePaused({ live }: { live: HudLive }) {
  const { pause, origin } = live.view

  if (!pause) return null
  const media =
    live.view.media.length === 1
      ? live.view.media[0]?.kind === 'mic'
        ? 'The microphone is paused. Nothing is being sent.'
        : 'The screen is paused. Nothing is being sent.'
      : 'Microphone and screen are paused. Nothing is being sent.'
  // Going on needs the permission Settings has now. When that changed, the way on is there.
  const changed = live.resume === 'settings' && pause.actions.includes('continue')
  const actions = pause.actions.map((action) =>
    changed && action === 'continue' ? 'openSettings' : action,
  )

  return (
    <Box tone="warning" kind="paused" role="alert" icon={Hand}>
      <div data-live-pause={pause.reason} className="space-y-1">
        <Title>{pause.title}</Title>
        <p>{pause.line}</p>
        {pause.more && <p>{pause.more}</p>}
        <p data-live-paused-media className="font-semibold text-status-warning">
          {sky(media)}
        </p>
        <p>
          {sky(
            pause.reason === 'screen_permission'
              ? 'Live comes back on its own once you allow it.'
              : pause.comesBack
                ? COMES_BACK[pause.comesBack]
                : 'Live does not come back on its own.',
          )}
        </p>
        {changed && (
          <p data-live-resume-changed>
            {sky('The Live choice or its permission changed in Settings. Check it there first.')}
          </p>
        )}
        {origin && <p className="text-tertiary">{origin}</p>}
      </div>
      <Row>
        {actions.map((action, index) => (
          <Button
            key={action}
            size="sm"
            variant={index === 0 ? 'secondary' : 'ghost'}
            // Ending is never held back by a command still on its way.
            disabled={
              action === 'end'
                ? !live.canEnd
                : live.busy || (action === 'continue' && live.resume !== 'yes')
            }
            onClick={() => live.onAction(action)}
          >
            {sky(ACTIONS[action], { more: live.view.raise?.more ?? '' })}
          </Button>
        ))}
      </Row>
    </Box>
  )
}

/** Asked close to the cap, while Live goes on. With no answer the cap stands. */
export function LiveCapQuestion({ live }: { live: HudLive }) {
  if (!live.capQuestion) return null
  const title = sky('Close to the cap')

  return (
    <Box tone="warning" kind="cap" role="group" label={title} icon={Hand}>
      <Title>{title}</Title>
      <p>{live.capQuestion}</p>
      <p>{sky('Estimate. The provider bills your account.')}</p>
      <Row>
        <Button size="sm" variant="secondary" disabled={live.busy} onClick={() => live.onCap(true)}>
          {sky(ACTIONS.raiseCap, { more: live.view.raise?.more ?? '' })}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => live.onCap(false)}>
          {sky('Keep the cap')}
        </Button>
      </Row>
    </Box>
  )
}

/** Main said something about Live this page could not read. Nothing is assumed either way. */
export function LiveUnknown({ live }: { live: HudLive }) {
  return (
    <Box tone="danger" kind="unknown" role="alert" icon={TriangleAlert}>
      <Title>{sky('I cannot read the state of Live mode')}</Title>
      <p>
        {sky(
          'I do not know whether the microphone and the screen are being sent. Stop to be sure.',
        )}
      </p>
      <p>{sky('Esc twice pauses. Stop ends it.')}</p>
      <Row>
        <Button size="sm" variant="secondary" disabled={!live.canEnd} onClick={live.onEnd}>
          {sky('Stop Live')}
        </Button>
      </Row>
    </Box>
  )
}

/** A Live command main refused, in the words of its own code. */
export function LiveError({ live }: { live: HudLive }) {
  const { error } = live

  if (!error) return null

  return (
    <Box tone="danger" kind="error" role="alert" icon={TriangleAlert}>
      <div data-live-error={error.code} className="space-y-1">
        <Title>{error.title}</Title>
        {error.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <Row>
        {error.settings && (
          <Button size="sm" variant="secondary" onClick={live.onOpenSettings}>
            {sky('Open Settings')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={live.onDismiss}>
          {sky('Got it')}
        </Button>
      </Row>
    </Box>
  )
}

/** Live cannot be turned on yet: what is missing, and the way to Settings. */
export function LiveSetupNotice({ live }: { live: HudLive }) {
  if (!live.setup) return null
  if (live.setup === 'expiredOffer')
    return (
      <Box tone="plain" kind="expired-offer" role="alert" icon={AudioLines}>
        <p>{sky('The call confirmation expired. Start again.')}</p>
      </Box>
    )
  const consent = live.setup === 'consent'
  const connection = live.setup === 'voiceConnection'
  const title = sky(
    connection
      ? 'I could not use your saved Voice connection.'
      : consent
        ? 'Live mode needs your permission'
        : 'Live mode is not set up yet',
  )

  return (
    <Box tone="plain" kind={`setup-${live.setup}`} role="group" label={title} icon={Settings}>
      <Title>{title}</Title>
      <p>
        {sky(
          connection
            ? 'Check the OpenAI connection in Settings › Voice.'
            : consent
              ? 'Give the Live mode permission in Settings › Skyberga. The permission for Jev does not count here.'
              : 'Choose the provider and what goes live in Settings › Skyberga.',
        )}
      </p>
      <Row>
        <Button size="sm" variant="secondary" onClick={live.onOpenSettings}>
          {sky('Open Settings')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => live.onAnswer(false)}>
          {sky('Not now')}
        </Button>
      </Row>
    </Box>
  )
}

/** Asked before Live turns on, every time: what goes live, to whom, and how it ends. */
export function LiveQuestion({ live }: { live: HudLive }) {
  if (live.preparingVoiceConnection)
    return (
      <Box tone="plain" kind="preparing-voice-connection" role="group" icon={AudioLines}>
        <p role="status">{sky('Checking your Voice connection…')}</p>
        <Row>
          <Button size="sm" variant="ghost" onClick={() => live.onAnswer(false)}>
            {sky('Cancel')}
          </Button>
        </Row>
      </Box>
    )
  if (!live.question) return null
  const { voiceConnectionQuestion } = live
  const title = sky(voiceConnectionQuestion ? 'Start OpenAI call?' : 'Turn Live mode on?')

  return (
    <Box tone="plain" kind="question" role="group" label={title} icon={AudioLines}>
      <Title>{title}</Title>
      <p data-live-question>{live.question}</p>
      <p>{sky('Protected apps and password fields pause everything.')}</p>
      <p>{sky('Esc twice pauses. Stop ends it.')}</p>
      <Row>
        <Button size="sm" disabled={live.busy} onClick={() => live.onAnswer(true)}>
          {sky(voiceConnectionQuestion ? 'Start call' : 'Turn Live on')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => live.onAnswer(false)}>
          {sky(voiceConnectionQuestion ? 'Cancel' : 'Not now')}
        </Button>
      </Row>
    </Box>
  )
}
