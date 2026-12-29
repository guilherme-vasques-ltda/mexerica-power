// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { SESSION_DRAG_TYPE } from '../../app/workspace/splitLayout'
import { t } from '../../i18n'
import { usePinnedInputHighlight } from '../../mexerica/home/usePinnedInputHighlight'

import { BOT_PIN_DRAG_TYPE } from './bot-pin-drag'
import { bubbled, bubbleSpan, LANE, PIN_FACE, PIN_LABEL, previewPinOrder } from './bot-pin-order'
import { TypingPreview } from './bot-status-line'
import { BotPinFace } from './BotPinFace'
import { BotPinPreview } from './BotPinPreview'
import { PinBubble } from './PinBubble'
import { setRowDragImage } from './rowDragImage'
import { SidebarPinShelf } from './SidebarPinShelf'
import { useBotPinDrag } from './useBotPinDrag'
import { usePinPreview } from './usePinPreview'

import type { PinFace } from './bot-pin-order'
import type { Item, ItemMenuRequest } from './types'
import type { ReactNode } from 'react'

type Props = {
  order?: string[]
  onPlace?: (item: Item, before: Item | null) => void
  bots: Item[]
  pinned: (item: Item) => boolean
  toggle: (item: Item) => void
  onItemMenu: (menu: ItemMenuRequest) => void
  onSelect: (key: string) => void
  teamId: string
  visible?: boolean
  children: ReactNode
}

/** Pins share the existing personal, team-scoped Favorites store. */
export function SidebarBotPins({
  bots,
  pinned,
  toggle,
  onSelect,
  onItemMenu,
  teamId,
  visible = true,
  children,
  order = [],
  onPlace,
}: Props) {
  const [openPreview, setOpenPreview] = useState<string | null>(null)
  const pressed = useRef<string | null>(null)
  const pins = bots.filter(pinned).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  const {
    zone: pinZone,
    element: pinShelf,
    columns: availableColumns,
    cellWidth,
    preview: pinPreview,
    move: movePin,
    commit: commitPin,
    reset: resetPin,
  } = usePinPreview(pins, (item, before) => {
    if (onPlace) onPlace(item, before)
    else if (!pinned(item)) toggle(item)
  })

  usePinnedInputHighlight(teamId, pins, visible, pinShelf)
  const { dragged, setDragged, ghost, ...pointerHandlers } = useBotPinDrag(
    bots,
    pinned,
    toggle,
    (bot, target, x, y) => {
      const dataTransfer = new DataTransfer()

      dataTransfer.effectAllowed = 'copyMove'

      dataTransfer.setData(
        SESSION_DRAG_TYPE,
        JSON.stringify({ sessionId: bot.key.replace('agent-session:', ''), teamId }),
      )
      const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer }

      target.dispatchEvent(new DragEvent('dragenter', init))
      target.dispatchEvent(new DragEvent('dragover', init))
      requestAnimationFrame(() => target.dispatchEvent(new DragEvent('drop', init)))
    },
    {
      onMove: (key, x, y) => {
        setOpenPreview(null)
        movePin(key, x, y)
      },
      onPinDrop: commitPin,
      onEnd: resetPin,
    },
  )
  const [over, setOver] = useState(false)
  const draggedBot = bots.find((bot) => bot.key === dragged)
  const preview = pinPreview && pinPreview.key === draggedBot?.key ? pinPreview.before : undefined
  const displayPins = previewPinOrder(pins, draggedBot, preview)
  const columns = Math.max(1, Math.min(displayPins.length, availableColumns))
  const rows = Math.max(1, Math.ceil(displayPins.length / columns))
  const faceSize = Math.min(PIN_FACE, cellWidth - 10)
  const cellHeight = LANE + faceSize + PIN_LABEL + (displayPins.some(showsDraft) ? 14 : 0)
  const faces = displayPins.map((pin): PinFace =>
    typingCorner(pin) || pin.trailing ? 'mark' : bubbled(pin) ? 'bubble' : undefined,
  )

  const dropBot = (data: DataTransfer) =>
    bots.find((bot) => bot.key === data.getData(BOT_PIN_DRAG_TYPE))

  return (
    <div {...pointerHandlers} className="flex min-h-full select-none flex-col">
      {draggedBot &&
        createPortal(
          <div
            ref={ghost}
            className="pointer-events-none fixed left-0 top-0 z-drag flex w-[88px] flex-col items-center gap-1 rounded-xl bg-surface-raised/90 p-2 shadow-lg"
          >
            <BotPinFace item={draggedBot} size={faceSize} />
            <span className="w-full truncate text-center text-[11px] text-main">
              {draggedBot.label}
            </span>
          </div>,
          document.body,
        )}
      <SidebarPinShelf open={Boolean(pins.length || draggedBot)}>
        <div
          ref={pinZone}
          data-bot-pin-zone
          aria-label={t('Pinned Bots')}
          style={{
            gridTemplateColumns: `repeat(${String(columns)}, ${String(cellWidth)}px)`,
            gridTemplateRows: `repeat(${String(rows)}, ${String(cellHeight)}px)`,
            gridAutoFlow: 'row',
          }}
          className={clsx(
            'relative grid justify-center gap-1 rounded-xl p-1 transition-colors',
            (over || draggedBot) && 'bg-state-hover',
          )}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes(BOT_PIN_DRAG_TYPE)) return
            event.preventDefault()
            event.stopPropagation()
            event.dataTransfer.dropEffect = 'move'
            setOver(true)
            if (dragged) movePin(dragged, event.clientX, event.clientY)
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
          }}
          onDrop={(event) => {
            const bot = dropBot(event.dataTransfer)

            if (!bot) return
            event.preventDefault()
            event.stopPropagation()
            commitPin(bot)
            setDragged(null)
            setOver(false)
          }}
        >
          {displayPins.map((bot, i) => (
            <div
              key={bot.key}
              data-pin-slot={bot.key}
              className={clsx('relative shrink-0', bot.key === dragged && 'opacity-60')}
              style={{ width: cellWidth }}
            >
              <BotPinPreview
                bot={bot}
                open={!dragged && openPreview === bot.key}
                onOpenChange={(open) => {
                  if (open && pressed.current === bot.key) return
                  setOpenPreview((current) =>
                    open && !dragged ? bot.key : current === bot.key ? null : current,
                  )
                }}
                trigger={
                  <button
                    data-bot-pin-key={bot.key}
                    draggable
                    aria-label={bot.label}
                    onPointerDown={() => {
                      pressed.current = bot.key
                      setOpenPreview(null)
                    }}
                    onPointerLeave={() => {
                      pressed.current = null
                    }}
                    onFocus={(event) => {
                      if (!dragged && event.currentTarget.matches(':focus-visible'))
                        setOpenPreview(bot.key)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setOpenPreview(null)
                    }}
                    aria-description={pinDescription(bot)}
                    onClick={(event) => {
                      setOpenPreview(null)
                      if (bot.onActivate) bot.onActivate(event.metaKey || event.ctrlKey)
                      else onSelect(bot.key)
                    }}
                    onContextMenu={(event) => {
                      setOpenPreview(null)
                      event.preventDefault()
                      onItemMenu({ item: bot, x: event.clientX, y: event.clientY })
                    }}
                    onDragStart={(event) => {
                      setOpenPreview(null)
                      event.dataTransfer.effectAllowed = 'copyMove'
                      event.dataTransfer.setData(BOT_PIN_DRAG_TYPE, bot.key)
                      const sessionId = bot.key.replace('agent-session:', '')

                      event.dataTransfer.setData(
                        SESSION_DRAG_TYPE,
                        JSON.stringify({ sessionId, teamId }),
                      )
                      setRowDragImage(
                        event,
                        event.currentTarget.parentElement ?? event.currentTarget,
                        bot.label,
                      )
                    }}
                    style={{ height: cellHeight, paddingTop: LANE }}
                    className={clsx(
                      'flex w-full flex-col items-center justify-start gap-0.5 rounded-xl pb-1 hover:bg-state-hover focus-visible:outline focus-visible:outline-line-focus',
                      'data-[input-highlight=true]:bg-status-attention/[0.16] data-[input-highlight=true]:hover:bg-status-attention/20 motion-safe:transition-colors motion-safe:duration-200',
                      bot.active && 'bg-state-selected',
                    )}
                  >
                    <span className="relative">
                      <BotPinFace item={bot} size={faceSize} />
                      {bot.trailing && (
                        <span className="absolute -right-1 top-0">{bot.trailing}</span>
                      )}
                      {typingCorner(bot) && (
                        <span data-pin-typing className="absolute -right-5 -top-2">
                          <TypingPreview className="rounded-full border border-line-control bg-surface-raised px-1 py-[3px] shadow-sm" />
                        </span>
                      )}
                    </span>
                    {bubbled(bot) && !typingCorner(bot) && (
                      <PinBubble
                        bot={bot}
                        span={bubbleSpan(faces, i, columns, cellWidth)}
                        cellWidth={cellWidth}
                      />
                    )}
                    <span className="line-clamp-1 w-full shrink-0 break-words px-1 text-center text-[11px] leading-[14px] text-secondary">
                      {bot.label}
                    </span>
                    {showsDraft(bot) && (
                      <span
                        className="max-w-full truncate px-1 text-[11px] leading-3 text-tertiary"
                        title={t('Draft')}
                      >
                        {t('Draft')}
                      </span>
                    )}
                  </button>
                }
              />
            </div>
          ))}
        </div>
      </SidebarPinShelf>
      <div
        data-bot-pin-list
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes(BOT_PIN_DRAG_TYPE)) {
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
          }
        }}
        onDrop={(event) => {
          const bot = dropBot(event.dataTransfer)

          if (!bot) return
          event.preventDefault()
          event.stopPropagation()
          if (pinned(bot)) toggle(bot)
          setDragged(null)
        }}
        className="min-h-24 flex-1"
      >
        {children}
      </div>
    </div>
  )
}

/** A pin whose chat types shows small dots on the face's top corner, never over the face. */
const typingCorner = (bot: Item) => bubbled(bot) && bot.typing === true

const showsDraft = (bot: Item) => bot.hasDraft && !bot.active && bot.dot !== 'waiting'

function pinDescription(bot: Item): string | undefined {
  const labels = [
    bot.dot === 'waiting' ? t('Needs your input') : bot.dot ? t('Unread reply') : null,
    showsDraft(bot) ? t('Draft') : null,
  ].filter(Boolean)

  return labels.length ? labels.join('. ') : undefined
}
