import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

import { ArtifactFrame } from '../../components/agent/artifacts/ArtifactFrame'
import { useModalFocus } from '../../components/modalFocus'
import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'
import { useElementSize } from '../../grafana/useElementSize'
import { t } from '../../i18n'

import { playFitScale } from './playFit'
import { playTarget } from './playTarget'

import type { DesignFrame, DesignPage } from '../schema'

// One sentence for translators; each {key} becomes a key cap (odd split parts).
const PLAY_HINT = t(
  'Click the screen to follow its links, {left} {right} to move, {esc} to leave',
).split(/\{(left|right|esc)\}/)

const STAGE_PAD = 24

type Props = {
  page: DesignPage
  startId: string
  onReview?: (id: string) => void
  onClose: () => void
}

/**
 * The flow at full size: one screen at a time, its outgoing links as buttons,
 * arrow keys to walk the order the links give. The screen is live, and clicking
 * in it follows the link it means (see playTarget). A screen bigger than the
 * window shrinks to fit, so its bottom (often the call to action) stays in view.
 */
export function PlayMode({ page, startId, onClose, onReview }: Props) {
  const { panelRef } = useModalFocus(true, false)
  const frames = useMemo(
    () => page.objects.filter((o): o is DesignFrame => o.type === 'frame'),
    [page.objects],
  )
  // The walk order: from the start, follow first links depth-first, then any
  // screen the links never reach, in canvas order.
  const order = useMemo(() => {
    const byId = new Map(frames.map((f) => [f.id, f]))
    const seen = new Set<string>()
    const out: string[] = []
    const visit = (id: string) => {
      if (seen.has(id) || !byId.has(id)) return
      seen.add(id)
      out.push(id)
      for (const link of page.links) if (link.source === id) visit(link.target)
    }

    visit(startId)
    for (const f of [...frames].sort((a, b) => a.y - b.y || a.x - b.x)) visit(f.id)

    return out
  }, [frames, page.links, startId])
  const [phone, setPhone] = useState(false)
  const [missing, setMissing] = useState(false)
  const [currentId, setCurrentId] = useState(startId)
  const [history, setHistory] = useState<string[]>([])
  const current = frames.find((f) => f.id === currentId) ?? frames[0]
  const index = order.indexOf(currentId)
  const outgoing = page.links.filter((l) => l.source === currentId)
  const { ref: stageRef, width: stageWidth, height: stageHeight } = useElementSize<HTMLDivElement>()

  const go = (id: string) => {
    if (!frames.some((f) => f.id === id)) {
      setMissing(true)

      return
    }
    setMissing(false)
    setHistory((h) => [...h, currentId])
    setCurrentId(id)
  }
  const back = () => {
    setMissing(false)
    const prev = history.at(-1)

    if (prev) {
      setHistory((h) => h.slice(0, -1))
      setCurrentId(prev)
    } else if (index > 0) setCurrentId(order[index - 1])
  }
  const next = () => {
    const target = outgoing[0]?.target ?? order[index + 1]

    if (target) go(target)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') next()
      else if (e.key === 'ArrowLeft') back()
      else return
      e.preventDefault()
    }

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  })

  if (!current) return null
  // The stage pads the screen by STAGE_PAD on every side.
  const device = phone ? { width: 360, height: 720 } : current
  const scale = playFitScale(device, {
    width: stageWidth - 2 * STAGE_PAD,
    height: stageHeight - 2 * STAGE_PAD,
  })

  return createPortal(
    <div
      className="fixed inset-0 z-screen flex flex-col bg-main text-main"
      role="dialog"
      ref={panelRef}
      tabIndex={-1}
      aria-modal="true"
      aria-label={t('Play')}
    >
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-main px-3 py-1">
        <span className="truncate text-[13px] font-medium">
          {t('Simulation')} · {current.title}
        </span>
        <span className="text-[12px] text-secondary">
          {String(index + 1)} / {String(order.length)}
        </span>
        <span className="flex-1" />
        <Button size="sm" variant="ghost" aria-pressed={phone} onClick={() => setPhone(!phone)}>
          {phone ? t('Original size') : t('Phone')}
        </Button>
        {onReview && (
          <Button size="sm" variant="secondary" onClick={() => onReview(current.id)}>
            {t('Review screen')}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setMissing(false)
            setHistory([])
            setCurrentId(startId)
          }}
        >
          {t('Restart')}
        </Button>
        <span className="hidden items-center gap-1 text-[11px] text-secondary sm:inline-flex">
          {PLAY_HINT.map((part, i) => (i % 2 ? <Kbd key={part} combo={part} /> : part))}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('Close')}
          className="text-main hover:bg-state-hover"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div
        ref={stageRef}
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden"
        style={{ padding: STAGE_PAD }}
      >
        <div
          className="shrink-0 overflow-hidden rounded-md bg-white shadow-[0_12px_48px_rgba(0,0,0,0.6)]"
          style={{ width: device.width * scale, height: device.height * scale }}
        >
          <div
            style={{
              width: device.width,
              height: device.height,
              transform: `scale(${String(scale)})`,
              transformOrigin: 'top left',
            }}
          >
            <ArtifactFrame
              simulation
              key={current.id}
              html={current.html}
              title={current.title}
              className="h-full w-full"
              // A click inside the screen moves focus into it; Esc and ← → still work.
              onEscape={onClose}
              onArrow={(direction) => (direction === 'left' ? back() : next())}
              onClickTarget={(click) => {
                const target = playTarget(click, outgoing, frames)

                if (target) go(target)
                else if (click.clickable || click.goto) setMissing(true)
              }}
            />
          </div>
        </div>
      </div>
      {missing && (
        <p role="status" className="p-2 text-center text-sm">
          {t('This button has no working destination.')}
        </p>
      )}
      <div className="flex max-h-[30vh] min-h-14 shrink-0 flex-wrap items-center justify-center gap-2 overflow-auto border-t border-main p-2">
        <Button
          variant="ghost"
          size="sm"
          className="text-main hover:bg-state-hover"
          disabled={history.length === 0 && index <= 0}
          onClick={back}
        >
          <ArrowLeft className="h-4 w-4" /> {t('Back')}
        </Button>
        {outgoing.length > 0 ? (
          outgoing.map((link) => {
            const target = frames.find((f) => f.id === link.target)

            return (
              <Button key={link.id} variant="primary" size="sm" onClick={() => go(link.target)}>
                {link.label || target?.title || t('Next')}
                <ArrowRight className="h-4 w-4" />
              </Button>
            )
          })
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="text-main hover:bg-state-hover"
            disabled={index < 0 || index >= order.length - 1}
            onClick={next}
          >
            {t('Next')} <ArrowRight className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>,
    document.body,
  )
}
