import clsx from 'clsx'
import { Hand, TriangleAlert } from 'lucide-react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { SkyKey } from './copy.ts'
import type { HudAction } from './hud-copy.ts'
import type { HudNotice as Notice, HudSummary as Summary } from './hud-view.ts'

const LABELS: Record<HudAction, SkyKey> = {
  resume: 'Resume',
  endSession: 'End session',
  retry: 'Try again',
  dismiss: 'Got it',
  openSettings: 'Open Settings',
  testKey: 'Test the key',
  protectedApps: 'See protected apps',
  askWithText: 'Ask with text only',
}

/**
 * A pause or an error, said plainly, with what the person can do about it. Resume is the only
 * way back from a pause: it is a click, and it stays off (not hidden) while the cause remains.
 */
export function HudNotice({
  notice,
  resuming,
  onAction,
}: {
  notice: Notice
  /** Resume was clicked and main has not answered yet. */
  resuming: boolean
  onAction: (action: HudAction) => void
}) {
  const pause = notice.kind === 'pause'
  const Icon = pause ? Hand : TriangleAlert

  return (
    <div
      role="alert"
      data-kind={notice.kind}
      className={clsx(
        'mx-3 mt-3 rounded-xl border p-3',
        pause
          ? 'border-status-warning/40 bg-status-warning/10'
          : 'border-status-danger/40 bg-status-danger/10',
      )}
    >
      <div className="flex gap-2">
        <Icon
          aria-hidden
          size={15}
          className={clsx('mt-0.5 shrink-0', pause ? 'text-status-warning' : 'text-status-danger')}
        />
        <div className="min-w-0 space-y-1 text-[12px] leading-[17px] text-secondary">
          {notice.heading && <p className="text-[12.5px] font-bold text-main">{notice.heading}</p>}
          {notice.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          {notice.note && <p className="font-semibold text-status-warning">{notice.note}</p>}
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {notice.actions.map((action, index) =>
          action === 'resume' ? (
            <Button
              key={action}
              size="sm"
              disabled={notice.resumeBlocked || resuming}
              onClick={() => onAction(action)}
            >
              {sky(resuming ? 'Resuming…' : 'Resume')}
            </Button>
          ) : (
            <Button
              key={action}
              size="sm"
              variant={index === 0 ? 'secondary' : 'ghost'}
              onClick={() => onAction(action)}
            >
              {sky(LABELS[action])}
            </Button>
          ),
        )}
      </div>
    </div>
  )
}

/** What a session that ended showed, did and left undone. */
export function HudSummary({ summary }: { summary: Summary }) {
  return (
    <div className="mx-3 mt-3 rounded-xl border border-line-control bg-surface-sunken p-3">
      <ul
        aria-label={sky('What happened in this session')}
        className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] tabular-nums text-secondary"
      >
        {summary.counts.map((count) => (
          <li key={count}>{count}</li>
        ))}
      </ul>
      {summary.uncertain && (
        <p
          role="alert"
          className="mt-2 flex gap-1.5 text-[12px] font-semibold leading-[17px] text-status-warning"
        >
          <TriangleAlert aria-hidden size={14} className="mt-0.5 shrink-0" />
          {summary.uncertain}
        </p>
      )}
    </div>
  )
}
