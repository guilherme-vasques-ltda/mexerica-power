import clsx from 'clsx'
import { Cloud, KeyRound, Orbit, Route, ShieldCheck, Sparkles } from 'lucide-react'

import { sky } from './copy.ts'
import { sourceStatus } from './jev-view.ts'

import type { JevStatus, Keys } from './jev-view.ts'

const ICONS = {
  cloud: Cloud,
  key: KeyRound,
  route: Route,
  spark: Sparkles,
  orbit: Orbit,
  shield: ShieldCheck,
}
const TONES: Record<JevStatus['tone'], string> = {
  success: 'text-status-success',
  neutral: 'text-secondary',
  warning: 'text-status-warning',
  danger: 'text-status-danger',
}

/**
 * What is deciding right now, above the choice: the source the person picked among the five,
 * or only this Mac and the reason. It never names a source that was not chosen as the one in
 * use.
 */
export function JevStatusLine({ settings }: { settings: Keys }) {
  const status = sourceStatus(settings, sky)
  const Icon = ICONS[status.icon]

  return (
    <div role="status" data-jev-in-use={status.tone} className="flex gap-2 text-[12.5px]">
      <Icon aria-hidden size={15} className={clsx('mt-0.5 shrink-0', TONES[status.tone])} />
      <p className="min-w-0 text-secondary">
        <strong className={clsx('font-bold', TONES[status.tone])}>{status.title}</strong>
        {status.line && <span className="block">{status.line}</span>}
      </p>
    </div>
  )
}
