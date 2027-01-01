// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { watchActive } from '../../../../../packages/skyberga/src/watch.ts'
import { watchCopy } from '../../../../../packages/skyberga/src/watch-copy.ts'
import { HoldNotice } from './HoldNotice'
import { CloseJob } from './JobResults'
import { BarPoint } from './PointHelp'
import { SkybergaBar } from './SkybergaBar'
import { WatchCard } from './WatchCard'
import { skyLanguage } from './copy.ts'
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
  const watchStatus = watch && watchCopy(skyLanguage())[watch.phase]
  const compact = rest.small || Boolean(rest.view.ending)

  return (
    <SkybergaBar
      {...rest}
      frame={bar.update}
      onMove={bar.onMove}
      onWatchStop={compact ? onWatchStop : undefined}
      watchStatus={watchStatus === rest.view.short ? undefined : watchStatus}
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
