import { X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { compareRange, comparisonScenes } from './comparison'
import { CutPlayer } from './CutPlayer'

import type { Cut } from './media/cut'
import type { Production } from './production'
import type { ComponentProps } from 'react'

export function CompareScene({
  cut,
  before,
  plan,
  scene,
  close,
}: {
  cut: Cut
  before: Production
  plan: Production
  scene: number
  close?: () => void
}) {
  const [after, setAfter] = useState(true)
  const [blending, blend] = useState(false)
  const range = compareRange(plan.cenas[scene], plan.segundos, before.cenas[scene])

  return (
    <div className="space-y-2" data-motion-compare="">
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label={t('Compare versions')}
      >
        {[false, true].map((next) => (
          <Button
            key={String(next)}
            variant={next === after ? 'secondary' : 'ghost'}
            size="xs"
            aria-pressed={next === after}
            onClick={() => {
              blend(false)
              setAfter(next)
            }}
          >
            {next ? `B · ${t('After')}` : `A · ${t('Before')}`}
          </Button>
        ))}
        {close && <IconButton size="sm" icon={<X />} label={t('Close')} onClick={close} />}
      </div>
      <CutPlayer
        cut={cut}
        plan={after ? plan : before}
        range={range}
        jump={range}
        compare={
          before.formato === plan.formato
            ? { other: after ? before : plan, blending, blend }
            : undefined
        }
      />
    </div>
  )
}

export function ComparePlayer({
  scene,
  before,
  ...props
}: ComponentProps<typeof CutPlayer> & { scene: number; before?: Production }) {
  const [comparing, compare] = useState(false)
  const changed = before && comparisonScenes(before, props.plan).includes(scene)

  if (before && changed && comparing)
    return (
      <CompareScene
        cut={props.cut}
        before={before}
        plan={props.plan}
        scene={scene}
        close={() => compare(false)}
      />
    )

  return (
    <div className="space-y-1">
      <CutPlayer {...props} />
      {changed && (
        <Button size="xs" variant="secondary" onClick={() => compare(true)}>
          {t('Compare versions')}
        </Button>
      )}
    </div>
  )
}
