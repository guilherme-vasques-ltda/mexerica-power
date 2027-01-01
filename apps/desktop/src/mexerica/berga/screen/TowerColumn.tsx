import { PanelRightClose } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef } from 'react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'
import { PanelResizeHandle } from '../../PanelResizeHandle'
import { openFullControlTower } from '../navigation'
import { useBergaEnabled } from '../queries'
import { TowerUnavailable } from '../TowerChrome'

import {
  COLUMN_MAX,
  COLUMN_MIN,
  NARROW_CHAT,
  setTowerColumn,
  setTowerColumnContext,
  useTowerColumn,
} from './column'
import { ColumnWork } from './ColumnWork'
import { WaitingCount } from './WaitingCount'

const resize = (width: number) => setTowerColumn({ width })

/** Tells the column how wide the chat it sits in is. */
function useChatWidth() {
  const ref = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const chat = ref.current?.parentElement

    if (!chat) return
    const measure = () =>
      setTowerColumnContext({ narrow: chat.clientWidth > 0 && chat.clientWidth < NARROW_CHAT })

    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)

    observer.observe(chat)

    return () => observer.disconnect()
  }, [])

  return ref
}

/** The Control tower as the right column of Berga's new screen. */
export function TowerColumn({
  teamId,
  userId,
  summaryOpen,
  onOpenConversation,
}: {
  teamId: string
  userId: string
  summaryOpen: boolean
  onOpenConversation: (sessionId: string) => void
}) {
  const { open, width } = useTowerColumn()
  const enabled = useBergaEnabled(teamId)
  const probe = useChatWidth()

  useEffect(() => {
    setTowerColumnContext({ summary: summaryOpen })

    return () => setTowerColumnContext({ summary: false })
  }, [summaryOpen])

  return (
    <>
      <span ref={probe} hidden />
      {!open && enabled && (
        <WaitingCount key={`${teamId}:${userId}`} teamId={teamId} userId={userId} />
      )}
      {open && (
        <aside
          data-tower-column=""
          aria-label={t('Control tower')}
          style={{ width }}
          className="relative col-start-2 row-span-full flex min-h-0 flex-shrink-0 flex-col border-s border-line-control/60 bg-surface-sheet"
        >
          <PanelResizeHandle
            label={t('Resize Control tower')}
            width={width}
            onWidth={resize}
            min={COLUMN_MIN}
            max={COLUMN_MAX}
          />
          <div className="flex h-11 flex-shrink-0 items-center gap-2 pe-2 ps-[18px]">
            <h2 className="min-w-0 flex-1 truncate text-[14px] font-bold text-primary">
              {t('Control tower')}
            </h2>
            <IconButton
              label={t('Collapse')}
              icon={<PanelRightClose aria-hidden className="rtl:-scale-x-100" />}
              onClick={() => setTowerColumn({ open: false })}
            />
          </div>
          {enabled ? (
            <ColumnWork
              key={`${teamId}:${userId}`}
              teamId={teamId}
              userId={userId}
              onOpenConversation={onOpenConversation}
            />
          ) : (
            <TowerUnavailable />
          )}
          <div className="flex flex-shrink-0 px-2 pb-2.5 pt-2">
            <Button size="sm" variant="ghost" onClick={() => openFullControlTower(teamId)}>
              {t('See all work')}
            </Button>
          </div>
        </aside>
      )}
    </>
  )
}
