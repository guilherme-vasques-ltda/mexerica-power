// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { sky } from './copy.ts'

import type { HudView } from './hud-view.ts'
import type { SkybergaHudViewProps } from './SkybergaHud'

/** While Live is on there is something to stop, whatever the session is doing. */
export function headerOf(
  view: HudView,
  { live, voice, snapshot, cornerStatus }: SkybergaHudViewProps,
): HudView {
  const header = live?.entry.on ? { ...view, headerAction: 'stop' as const } : view
  const phase = live?.view.phase

  if (
    (!snapshot || snapshot.state === 'idle') &&
    (phase === 'paused' || phase === 'connecting' || phase === 'unknown' || live?.error)
  )
    return { ...header, title: sky('Live'), subtitle: '' }

  if (!cornerStatus) return header

  if (
    voice?.recording ||
    (live?.view.phase === 'listening' &&
      live.view.media.some(({ kind, state }) => kind === 'mic' && state === 'live'))
  )
    return { ...header, title: sky('Listening') }
  if (snapshot?.state === 'observing' && snapshot.activity !== 'highlighting')
    return { ...header, title: sky('Thinking') }
  if (snapshot?.state === 'idle' && !live?.entry.on) return { ...header, title: sky('Ready') }

  return header
}
