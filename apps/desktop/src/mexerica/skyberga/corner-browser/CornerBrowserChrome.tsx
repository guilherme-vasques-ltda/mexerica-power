import { Hand, LockKeyhole, Maximize2, Minimize2, Pause, Play, Square, X } from 'lucide-react'
import { Button } from '../../../components/ui/button.tsx'
import { MexeriquinhaImage } from '../../MexeriquinhaImage.tsx'
import { isCornerResult } from '../../../../shared/mexerica/skyberga-corner.ts'
import { SendQuestion } from './SendQuestion.tsx'
import type {
  CornerBrowserAction,
  CornerBrowserState,
  CornerBrowserView,
} from '../../../../shared/mexerica/skyberga-corner.ts'

export type CornerCopy = {
  title: string
  working: string
  paused: string
  needsYou: string
  manual: string
  manualHint: string
  loginHint: string
  loginAgain: string
  handoff: string
  stopped: string
  sending?: string
  unconfirmed?: string
  done: string
  pause: string
  resume: string
  stop: string
  close: string
  expand: string
  shrink: string
  take: string
  login: string
  return: string
  yes: string
  no: string
  copy: string
  openPage: string
}

type Props = {
  view: CornerBrowserView
  copy: CornerCopy
  onAction: (action: CornerBrowserAction) => void
  focusWarning?: string
}

function statusOf(state: CornerBrowserState, copy: CornerCopy) {
  if (state.mode === 'sending') return copy.sending ?? copy.working
  if (state.mode === 'unconfirmed') return copy.unconfirmed ?? copy.stopped

  return state.mode === 'asking' || state.mode === 'login' || state.mode === 'handoff'
    ? copy.needsYou
    : copy[state.mode]
}

const noDrag = '[-webkit-app-region:no-drag]'

export function CornerBrowserChrome({ view, copy, onAction, focusWarning }: Props) {
  const { state, site, host, expanded } = view
  const final = isCornerResult(state)
  const end = final ? copy.close : copy.stop
  const EndIcon = final ? X : Square
  const ResizeIcon = expanded ? Minimize2 : Maximize2
  const resize = expanded ? copy.shrink : copy.expand
  const subtitle =
    state.mode === 'manual'
      ? copy.manualHint
      : state.mode === 'login'
        ? state.again
          ? copy.loginAgain
          : copy.loginHint
        : state.mode === 'handoff'
          ? copy.handoff
          : site

  return (
    <section
      aria-label={copy.title}
      className="w-full overflow-hidden rounded-[14px] border border-line-control bg-surface-raised text-primary"
    >
      <header className="flex min-w-0 items-center gap-2 px-3 py-2 [-webkit-app-region:drag]">
        <MexeriquinhaImage
          art="berga"
          state={state.mode === 'working' ? 'trabalhando' : 'livre'}
          animate={false}
          size={28}
          className="size-7 flex-none object-contain"
        />
        <div aria-live="polite" className="min-w-0 flex-1 text-xs leading-tight">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold">
            <span aria-hidden="true" className="size-2 flex-none rounded-full bg-action-primary" />
            <span>{statusOf(state, copy)}</span>
          </div>
          {subtitle && <div className="break-words text-secondary">{subtitle}</div>}
        </div>
        <div className={`flex items-center gap-2 ${noDrag}`}>
          {state.mode === 'working' && expanded && (
            <Button variant="secondary" size="xs" onClick={() => onAction({ type: 'take' })}>
              <Hand aria-hidden="true" size={13} />
              {copy.take}
            </Button>
          )}
          {(state.mode === 'working' || state.mode === 'asking' || state.mode === 'sending') && (
            <Button
              variant="secondary"
              size={expanded && state.mode === 'working' ? 'xs' : 'icon-sm'}
              aria-label={copy.pause}
              title={copy.pause}
              onClick={() => onAction({ type: 'pause' })}
            >
              <Pause aria-hidden="true" size={13} />
              {expanded && state.mode === 'working' && copy.pause}
            </Button>
          )}
          {state.mode === 'manual' && (
            <Button size="xs" onClick={() => onAction({ type: 'return' })}>
              {copy.return}
            </Button>
          )}
          {state.mode === 'paused' && (
            <Button size="xs" onClick={() => onAction({ type: 'resume' })}>
              <Play aria-hidden="true" size={13} />
              {copy.resume}
            </Button>
          )}
          <Button
            variant="secondary"
            size="icon-sm"
            aria-label={end}
            title={end}
            onClick={() => onAction({ type: final ? 'close' : 'stop' })}
          >
            <EndIcon aria-hidden="true" size={13} />
          </Button>
          {!final && (
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label={resize}
              title={resize}
              onClick={() => onAction({ type: expanded ? 'shrink' : 'expand' })}
            >
              <ResizeIcon aria-hidden="true" size={13} />
            </Button>
          )}
        </div>
      </header>
      {expanded && !final && state.mode !== 'login' && (
        <div className="flex items-center gap-1.5 border-t border-line-control bg-surface-sheet px-3 py-1 text-xs text-secondary">
          <LockKeyhole aria-hidden="true" size={12} />
          <bdi dir="ltr" className="min-w-0 break-all">
            {host}
          </bdi>
        </div>
      )}
      {(state.mode === 'login' || state.mode === 'handoff') && (
        <div className="flex justify-end px-3 pb-2">
          <Button size="xs" onClick={() => onAction({ type: 'take' })}>
            {state.mode === 'handoff' ? copy.take : copy.login}
          </Button>
        </div>
      )}
      {state.mode === 'asking' && state.question.send && (
        <SendQuestion
          key={state.question.id}
          question={state.question}
          focusWarning={focusWarning === state.question.id}
          answer={(yes) => onAction({ type: 'answer', id: state.question.id, yes })}
        />
      )}
      {state.mode === 'asking' && !state.question.send && (
        <section
          key={state.question.id}
          aria-label={state.question.title}
          className="border-t border-line-control px-3 py-2"
        >
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <strong className="min-w-0 break-words font-semibold">{state.question.title}</strong>
            <div className="flex flex-none gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onAction({ type: 'answer', id: state.question.id, yes: false })}
              >
                {copy.no}
              </Button>
              <Button
                size="sm"
                onClick={() => onAction({ type: 'answer', id: state.question.id, yes: true })}
              >
                {copy.yes}
              </Button>
            </div>
          </div>
          <p className="mt-1 text-xs text-secondary">{state.question.timeout}</p>
        </section>
      )}
      {final && (
        <div className="border-t border-line-control p-3 text-[13px]">
          <p className="break-words">{state.result}</p>
          <div className="mt-3 flex justify-end gap-2">
            {state.mode === 'done' && (
              <Button variant="secondary" size="xs" onClick={() => onAction({ type: 'copy' })}>
                {copy.copy}
              </Button>
            )}
            {state.canOpenPage && (
              <Button variant="secondary" size="xs" onClick={() => onAction({ type: 'open-page' })}>
                {copy.openPage}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
