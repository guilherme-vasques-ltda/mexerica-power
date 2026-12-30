// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  ArrowUp,
  Ban,
  CircleAlert,
  CornerDownRight,
  Hourglass,
  ListPlus,
  LoaderCircle,
  RotateCw,
  X,
} from 'lucide-react'

import { t } from '../../../i18n'
import { ComputerWaitStatus } from '../../../mexerica/computer-wait/ComputerWaitStatus'

import { sendingDraftIds } from './queuedAutoSend'
import { fileNameFromPath } from './textUtils'

import type { QueuedMessage } from './model'
import type { HTMLAttributes, MouseEvent } from 'react'

// This person's messages waiting in the session queue, in the order they run.
// Rendered between the conversation and the composer so the user can see what
// runs next, run one sooner, and take back anything they no longer want. A usage hold on messages
// from someone else (an agent or a Trigger) shows its status line alone.
export function QueuedStrip({
  items,
  onRemove,
  onMoveUp,
  onSteer,
  onRetry,
  onPromote,
  composerHasFocus,
  canSteer = false,
  canSteerItem,
  approval,
  steerLabel = t('Send into the running turn'),
  itemProps,
}: {
  items: QueuedMessage[]
  onRemove: (queuedId: string) => void
  onMoveUp: (queuedId: string) => void
  onSteer: (queuedId: string) => void
  /** Send a message that was not sent again. */
  onRetry?: (item: QueuedMessage) => void
  /** Hold one waiting for its offline computer up to 24 hours instead (MEP-796). */
  onPromote?: (item: QueuedMessage) => void
  composerHasFocus?: () => boolean
  canSteer?: boolean
  canSteerItem?: (queuedId: string) => boolean
  /** On a teammate's computer shared at "Ask me first": these wait for its owner, or were
   *  declined; or they wait for someone this person asked to sign the agent in. Said here,
   *  beside what waits, not in the banner above the composer. */
  approval?: { status: 'pending' | 'denied'; text: string } | null
  steerLabel?: string
  itemProps?: (queuedId: string) => HTMLAttributes<HTMLDivElement>
}) {
  if (items.length === 0 && !approval) return null
  // A message being sent is no longer in the queue, so it cannot change places.
  const sending = sendingDraftIds()
  const keepComposerFocus = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.button === 0 && composerHasFocus?.()) event.preventDefault()
  }

  return (
    <div className="flex flex-col gap-2 pb-2 pt-3">
      {items.length > 0 && <div className="text-xs text-tertiary">{t('Queued messages')}</div>}
      {approval && (
        <div role="status" className="flex min-w-0 items-start gap-1.5 text-[12px] text-secondary">
          {approval.status === 'pending' ? (
            <Hourglass
              aria-hidden
              className="mt-px h-3.5 w-3.5 shrink-0 text-warning"
              strokeWidth={2}
            />
          ) : (
            <Ban aria-hidden className="mt-px h-3.5 w-3.5 shrink-0 text-error" strokeWidth={2} />
          )}
          <span className="min-w-0">{approval.text}</span>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        {items.map((item, index) => {
          const label =
            item.text.trim() || item.filePaths.map(fileNameFromPath).join(', ') || t('Attachment')

          return (
            <div
              key={item.id}
              className="group flex items-center gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-2.5 py-1.5"
              title={label}
              {...itemProps?.(item.id)}
            >
              {item.failed ? (
                <CircleAlert
                  aria-hidden
                  className="h-3.5 w-3.5 flex-shrink-0 text-error"
                  strokeWidth={2}
                />
              ) : (
                <ListPlus className="h-3.5 w-3.5 flex-shrink-0 text-tertiary" strokeWidth={2} />
              )}
              <span className="flex-shrink-0 text-[11px] tabular-nums text-tertiary">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] text-secondary">{label}</div>
                <div className="flex flex-wrap gap-x-2 text-[11px] text-tertiary">
                  {item.failed && (
                    <span role="status" className="text-error">
                      {item.pendingComputerWait || item.deliveryUnconfirmed
                        ? t('Delivery could not be confirmed.')
                        : t('Your message was not sent: {reason}', { reason: item.failed })}
                    </span>
                  )}
                  {/* Held on the server for its offline computer (MEP-796). */}
                  {!item.failed && item.computerWait && (
                    <ComputerWaitStatus wait={item.computerWait} />
                  )}
                  {!item.failed && !item.computerWait && (
                    <span>
                      {approval?.status === 'pending'
                        ? t('Waiting')
                        : item.offlineSince
                          ? t('The computer is offline')
                          : t('Runs after the turn ahead')}
                    </span>
                  )}
                  {item.filePaths.length > 0 && (
                    <span>
                      {item.filePaths.length > 1
                        ? t('{n} files', { n: item.filePaths.length })
                        : t('1 file')}
                    </span>
                  )}
                </div>
              </div>
              {index > 0 &&
                !item.failed &&
                !items[index - 1]!.failed &&
                // A send held for its computer keeps its place, and nothing moves past it (MEP-796).
                !item.computerWait &&
                !items[index - 1]!.computerWait &&
                !sending.has(item.id) &&
                !sending.has(items[index - 1]!.id) && (
                  <button
                    type="button"
                    onMouseDown={keepComposerFocus}
                    onClick={() => onMoveUp(item.id)}
                    className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded text-tertiary transition-colors hover:bg-state-hover hover:text-main"
                    title={t('Move up')}
                    aria-label={t('Move up')}
                  >
                    <ArrowUp className="h-3 w-3" strokeWidth={2.2} />
                  </button>
                )}
              {/* Waiting for its offline computer: its sender may hold it up to 24 hours (MEP-796). */}
              {onPromote && item.offlineSince && !item.failed && !item.computerWait && (
                <button
                  type="button"
                  onClick={() => onPromote(item)}
                  disabled={item.promotingComputerWait}
                  className="flex h-7 flex-shrink-0 items-center gap-1 rounded px-1.5 text-[11px] text-tertiary transition-colors enabled:hover:bg-state-hover enabled:hover:text-main disabled:opacity-40"
                  title={t('Wait up to 24 hours for the computer to come back online')}
                >
                  {item.promotingComputerWait ? (
                    <LoaderCircle className="h-3 w-3 animate-spin" strokeWidth={2.2} />
                  ) : (
                    <Hourglass className="h-3 w-3" strokeWidth={2.2} />
                  )}
                  {t('Wait up to 24 hours')}
                </button>
              )}
              {/* A held send runs on its own turn: no retry or steer, only cancel (MEP-796). */}
              {!item.computerWait &&
                !item.pendingComputerWait &&
                !item.deliveryUnconfirmed &&
                (item.failed ? (
                  <button
                    type="button"
                    onClick={() => onRetry?.(item)}
                    className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded text-tertiary transition-colors hover:bg-state-hover hover:text-main"
                    title={t('Retry')}
                    aria-label={t('Retry')}
                  >
                    <RotateCw className="h-3 w-3" strokeWidth={2.2} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSteer(item.id)}
                    disabled={item.steering || !canSteer || canSteerItem?.(item.id) === false}
                    className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded text-tertiary transition-colors enabled:hover:bg-state-hover enabled:hover:text-main disabled:opacity-40"
                    title={steerLabel}
                    aria-label={steerLabel}
                  >
                    {item.steering ? (
                      <LoaderCircle className="h-3 w-3 animate-spin" strokeWidth={2.2} />
                    ) : (
                      <CornerDownRight className="h-3 w-3" strokeWidth={2.2} />
                    )}
                  </button>
                ))}
              <button
                type="button"
                onMouseDown={keepComposerFocus}
                onClick={() => onRemove(item.id)}
                disabled={
                  item.pendingComputerWait ||
                  item.deliveryUnconfirmed ||
                  item.cancellingComputerWait ||
                  item.computerWait?.sending
                }
                className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded text-tertiary transition-colors hover:bg-state-hover hover:text-main"
                title={item.computerWait ? t('Cancel wait') : t('Take back')}
                aria-label={item.computerWait ? t('Cancel wait') : t('Take back')}
              >
                {item.cancellingComputerWait ? (
                  <LoaderCircle className="h-3 w-3 animate-spin" strokeWidth={2.2} />
                ) : (
                  <X className="h-3 w-3" strokeWidth={2.2} />
                )}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
