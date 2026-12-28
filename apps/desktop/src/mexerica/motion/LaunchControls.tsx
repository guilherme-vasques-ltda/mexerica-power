import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { cleanTemplateText, eventLimits, launchPlan, locationReply } from './launch'
import { launchPainter } from './media/launchArt'

import type { LaunchEvent } from './launch'
import type { Production, Project } from './production'

const sample = launchPlan()

export function LaunchCard({ load }: { load: (project: Project) => void }) {
  const cover = useRef<HTMLCanvasElement>(null)
  const [failed, fail] = useState(false)

  useEffect(() => {
    let live = true

    void launchPainter()
      .then((draw) => {
        if (live && cover.current) draw(cover.current, 1.77, sample)
      })
      .catch(() => {
        if (live) fail(true)
      })

    return () => {
      live = false
    }
  }, [])

  return (
    <div className="mx-auto flex max-w-[420px] items-center gap-3 rounded-xl bg-surface-sheet p-2">
      {!failed && (
        <canvas
          className="aspect-[9/16] w-[80px] rounded-lg"
          ref={cover}
          width={270}
          height={480}
          aria-label={sample.cenas[0].texto}
        />
      )}
      <div className="min-w-0 space-y-2">
        <div>
          <h4 className="font-semibold">{t('Launch')} · Mexerica</h4>
          <p dir="auto" className="text-secondary">
            {sample.cenas[0].texto}
          </p>
          <p dir="ltr" className="text-xs text-tertiary">
            24 s · 9:16 / 16:9
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => load({ plan: sample, files: new Map() })}
        >
          {t('Use template')}
        </Button>
      </div>
    </div>
  )
}

export function Aspect({
  value,
  choose,
  disabled,
}: {
  value: Production['formato']
  choose: (format: Production['formato']) => void
  disabled: boolean
}) {
  return (
    <div dir="ltr" className="ms-auto flex gap-1">
      {(['9:16', '16:9'] as const).map((ratio) => (
        <Button
          key={ratio}
          size="xs"
          disabled={disabled}
          variant={ratio === value ? 'secondary' : 'ghost'}
          aria-pressed={ratio === value}
          onClick={() => choose(ratio)}
        >
          {ratio}
        </Button>
      ))}
    </div>
  )
}

export function EventFields({
  value,
  fallback,
  reply,
  changeReply,
  change,
}: {
  value: LaunchEvent
  fallback: LaunchEvent
  reply?: string
  changeReply: (text: string) => void
  change: (event: LaunchEvent, time: number) => void
}) {
  const labels = {
    nome: t('Name'),
    local: t('Location'),
    quando: `${t('Date')} · ${t('Time')}`,
    url: t('Website'),
  }
  const preview = { nome: 13.95, local: 13.95, quando: 18.5, url: 22 }

  return (
    <div className="space-y-2">
      {(Object.keys(eventLimits) as (keyof LaunchEvent)[]).map((key) => (
        <label key={key} className="flex items-center gap-2 text-xs">
          <span className="w-24 shrink-0">{labels[key]}</span>
          <input
            className={`${fieldClass} h-9`}
            dir="auto"
            maxLength={eventLimits[key]}
            value={value[key]}
            required
            onBlur={() => {
              if (!value[key].trim()) change({ ...value, [key]: fallback[key] }, preview[key])
            }}
            onFocus={() => change(value, preview[key])}
            onChange={(e) =>
              change({ ...value, [key]: cleanTemplateText(e.target.value) }, preview[key])
            }
          />
        </label>
      ))}
      {reply && value.local.trim() && !reply.includes(value.local) && (
        <div className="space-y-1 text-xs">
          <p className="break-words">
            {t('Review')} · {t('Location')} · {reply}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => changeReply(locationReply(value.local))}
          >
            {t('Update')} · {value.local}
          </Button>
        </div>
      )}
    </div>
  )
}
