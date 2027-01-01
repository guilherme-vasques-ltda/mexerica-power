// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { watchActive } from '../../../../../packages/skyberga/src/watch.ts'
import { HoldNotice } from './HoldNotice'
import { CloseJob } from './JobResults'
import { BarPoint } from './PointHelp'
import { SkybergaBar } from './SkybergaBar'
import { WatchCard } from './WatchCard'
import type { SessionSnapshot } from './bridge.ts'
import type { BarWiring } from './PointHelp'
import type { SkybergaBarProps } from './SkybergaBar'

type Props = Omit<SkybergaBarProps, 'frame' | 'onMove'> & {
  bar: BarWiring
  snapshot: SessionSnapshot | null
  shortcut?: string
  closeJob?: () => void
}

export function FloatingBar({ bar, snapshot, shortcut, closeJob, children, ...rest }: Props) {
  const watch = bar.update.watch
  const onWatchStop =
    watch && watchActive(watch.phase) && bar.onWatch
      ? () => bar.onWatch?.({ type: 'watchStop' })
      : undefined

  return (
    <SkybergaBar
      {...rest}
      frame={bar.update}
      onMove={bar.onMove}
      onWatchStop={rest.small ? onWatchStop : undefined}
    >
      {!rest.small && <BarPoint {...bar} state={snapshot?.state} shortcut={shortcut} />}
      {rest.view.toClose && closeJob && <CloseJob onClose={closeJob} />}
      {rest.view.ending && bar.onProof && (
        <HoldNotice ending={rest.view.ending} answer={bar.onProof} />
      )}
      {!rest.small && watch && bar.onWatch && !rest.view.ending && (
        <WatchCard
          key={watch.condition}
          frame={watch}
          background={snapshot?.mode === 'background'}
          send={bar.onWatch}
        />
      )}
      {children}
    </SkybergaBar>
  )
}
