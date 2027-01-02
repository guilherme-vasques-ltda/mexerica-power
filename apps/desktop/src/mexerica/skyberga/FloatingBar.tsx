// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { watchActive } from '../../../../../packages/skyberga/src/watch.ts'
import { watchCopy } from '../../../../../packages/skyberga/src/watch-copy.ts'
import { HoldNotice } from './HoldNotice'
import { CloseJob } from './JobResults'
import { BarPoint } from './PointHelp'
import { UnseenNotice } from './UnseenNotice'
import { SkybergaBar } from './SkybergaBar'
import { WatchCard } from './WatchCard'
import { skyLanguage } from './copy.ts'
import type { SessionSnapshot } from './bridge.ts'
import type { BarWiring } from './PointHelp'
import type { SkybergaBarProps } from './SkybergaBar'

type Props = Omit<SkybergaBarProps, 'onMove'> & {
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
  const { open, small, view } = rest
  const unseen = Boolean(bar.update.point?.unseen) && !view.ending
  const helps = open || Boolean(bar.update.point?.problem) || Boolean(bar.update.numbers)

  return (
    <SkybergaBar
      {...rest}
      onMove={bar.onMove}
      onWatchStop={small || view.ending ? onWatchStop : undefined}
      watchStatus={watchStatus === view.short ? undefined : watchStatus}
    >
      {unseen && bar.onPoint && <UnseenNotice onAct={bar.onPoint} />}
      {helps && !unseen && <BarPoint {...bar} state={snapshot?.state} shortcut={shortcut} />}
      {view.toClose && closeJob && <CloseJob onClose={closeJob} />}
      {view.ending && bar.onProof && <HoldNotice ending={view.ending} answer={bar.onProof} />}
      {!small && watch && bar.onWatch && !view.ending && (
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
