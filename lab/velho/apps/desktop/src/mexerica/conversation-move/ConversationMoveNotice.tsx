// Mexerica (MEP-2769): everything a move has to say, right above the message box.
import { ArrowRightLeft, Check, Clock, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { SharedComputerLearnMore } from '../../components/SharedComputerLearnMore'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { ComposerNotice } from '../composer-notice/ComposerNotice'
import { size } from '../files/labels'

import { DestinationServicesList } from './DestinationServicesList'
import {
  cancelMove,
  confirmMove,
  retryMove,
  retryWaiting,
  selectProjectChange,
  stopAndMove,
  undoMove,
} from './moveFlow'
import { readMove, subscribeMoves } from './moveStore'

import type { MoveState } from './moveStore'

function Asking({
  moveId,
  state,
  onCancelled,
}: {
  moveId: string
  state: Extract<MoveState, { step: 'asking' }>
  onCancelled: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const shown = useRef(moveId)
  const name = state.request.to.name

  useEffect(() => {
    shown.current = moveId
    box.current?.focus()

    return () => {
      shown.current = ''
    }
  }, [moveId])

  return (
    <div ref={box} tabIndex={-1} className="rounded-lg outline-none focus-visible:ring-2">
      <ComposerNotice
        icon={TriangleAlert}
        tone="warning"
        title={t('Move to {name}?', { name })}
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                cancelMove(moveId)
                onCancelled()
              }}
            >
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={state.confirming}
              onClick={() => void confirmMove(moveId, () => shown.current === moveId)}
            >
              {t('Move anyway')}
            </Button>
          </>
        }
      >
        {state.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {state.projectChanges &&
          !('unavailable' in state.projectChanges) &&
          state.projectChanges.files.map((file) => (
            <label key={file.path} className="flex items-center gap-2 text-[12px]">
              <Checkbox
                checked={state.plan.projectChanges.some((entry) => entry.path === file.path)}
                disabled={state.confirming}
                onCheckedChange={(checked) => selectProjectChange(moveId, file, checked)}
              />
              <span className="min-w-0 flex-1 break-all">
                {
                  {
                    added: t('Added'),
                    modified: t('Modified'),
                    deleted: t('Deleted'),
                    renamed: t('Renamed'),
                  }[file.status]
                }{' '}
                · {file.path}
              </span>
              <span className="shrink-0 text-tertiary">{file.size ? size(file.size) : ''}</span>
            </label>
          ))}
        {state.docs && <SharedComputerLearnMore />}
        {state.services && (
          <DestinationServicesList
            target={name}
            services={state.services}
            changed={state.changed}
          />
        )}
        {state.error && <p role="alert">{state.error}</p>}
      </ComposerNotice>
    </div>
  )
}

function Dismiss({ moveId }: { moveId: string }) {
  return (
    <IconButton
      size="sm"
      label={t('Dismiss')}
      icon={<X aria-hidden strokeWidth={2} />}
      onClick={() => cancelMove(moveId)}
    />
  )
}

export function ConversationMoveNotice({
  moveId,
  responding,
  onCancelled,
}: {
  moveId: string
  /** A response is in progress: a waiting move goes as soon as it ends. */
  responding: boolean
  /** Gives the focus back to the message box. */
  onCancelled: () => void
}) {
  const state = useSyncExternalStore(
    subscribeMoves,
    () => readMove(moveId),
    () => readMove(moveId),
  )

  useEffect(() => {
    if (!responding) retryWaiting(moveId)
  }, [responding, moveId])

  if (state?.request.surface !== 'composer' || state.step === 'checking') return null
  const { to, from } = state.request

  if (state.step === 'asking')
    return <Asking moveId={moveId} state={state} onCancelled={onCancelled} />
  if (state.step === 'waiting')
    return (
      <ComposerNotice
        icon={Clock}
        announce="status"
        title={t('Moves to {name} when the Agent finishes', { name: to.name })}
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                cancelMove(moveId)
                onCancelled()
              }}
            >
              {t('Cancel')}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => stopAndMove(moveId)}>
              {t('Stop and move now')}
            </Button>
          </>
        }
      />
    )
  if (state.step === 'moving')
    return (
      <ComposerNotice
        icon={ArrowRightLeft}
        announce="status"
        title={t('Moving to {name}…', { name: to.name })}
      />
    )
  if (state.step === 'moved')
    return (
      <ComposerNotice
        icon={Check}
        announce="status"
        title={t('The conversation now runs on {name}', { name: to.name })}
        actions={
          <>
            {state.canUndo && from.runtimeId && (
              <Button size="sm" variant="secondary" onClick={() => undoMove(moveId)}>
                {t('Undo')}
              </Button>
            )}
            <Dismiss moveId={moveId} />
          </>
        }
      >
        {state.projectPackage && (
          <p>{t('Project changes copied to {path}.', { path: state.projectPackage.path })}</p>
        )}
      </ComposerNotice>
    )

  return (
    <ComposerNotice
      icon={TriangleAlert}
      tone="error"
      announce="alert"
      title={t('The conversation is still on {name}', { name: from.name })}
      actions={
        <>
          {state.again && (
            <Button size="sm" variant="secondary" onClick={() => retryMove(moveId)}>
              {t('Try again')}
            </Button>
          )}
          <Dismiss moveId={moveId} />
        </>
      }
    >
      {state.reason}
    </ComposerNotice>
  )
}
