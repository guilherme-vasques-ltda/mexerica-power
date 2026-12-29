// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronLeft, ChevronRight, Compass, X } from 'lucide-react'
import { useCallback, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { UiSpotlight } from './UiSpotlight'
import { VisualGuidePreview } from './VisualGuidePreviews'
import { completeVisualGuide, useVisualGuideState } from './visualGuideStore'

import type { TourTargetId } from './UiSpotlight'

type GuideStop = {
  target: TourTargetId
  railLabel: string
  title: string
  description: string
  quickAsks?: readonly string[]
}

function guideStops(): readonly GuideStop[] {
  return [
    {
      target: 'inbox',
      railLabel: t('Inbox'),
      title: t('Your Inbox for approvals'),
      description: t(
        'Whenever a Bot needs your OK before sending a message or taking an important action, it waits here.',
      ),
    },
    {
      target: 'bots',
      railLabel: t('Conversations'),
      title: t('My Bots and your team'),
      description: t(
        'Berga stays pinned at the top as your CEO. Every specialist Bot you approve appears right below.',
      ),
    },
    {
      target: 'connectors',
      railLabel: t('Catalog'),
      title: t('Connectors, Bot by Bot'),
      description: t(
        'Link WhatsApp, Gmail, Calendar, or other tools here — and decide individually what each Bot can reach.',
      ),
      quickAsks: [t('Help me connect WhatsApp or Gmail')],
    },
    {
      target: 'settings',
      railLabel: t('Settings'),
      title: t('Other computers, mobile, VPS & Team'),
      description: t(
        'Sign in with the same account on another computer or phone to sync automatically, ask Berga to set up a 24/7 VPS, or invite people in Settings → Members.',
      ),
      quickAsks: [
        t('Help me connect a VPS'),
        t('How do I connect another computer?'),
        t('How do I invite someone to my team?'),
      ],
    },
  ]
}

/**
 * Skippable 4-stop interactive visual guide embedded in Berga's chat. Spotlights real desktop
 * rail controls with a reduced-motion-safe 2-pulse ring and uses live localized mini-previews.
 */
export function BergaVisualGuide({
  teamId,
  userId,
  visible,
  onAskBerga,
}: {
  teamId: string
  userId: string
  visible: boolean
  onAskBerga?: (prompt: string) => unknown
}) {
  const { open, epoch } = useVisualGuideState(teamId, userId)
  const [stepState, setStepState] = useState<{ epoch: number; index: number }>({ epoch, index: 0 })
  const index = stepState.epoch === epoch ? stepState.index : 0
  const setIndex = (updater: (current: number) => number) =>
    setStepState((prev) => ({
      epoch,
      index: updater(prev.epoch === epoch ? prev.index : 0),
    }))
  const stops = guideStops()
  const step = stops[Math.min(index, stops.length - 1)]

  const finish = useCallback(() => {
    completeVisualGuide(teamId, userId)
    setStepState({ epoch, index: 0 })
  }, [epoch, teamId, userId])

  if (!open || !visible) return null

  const total = stops.length
  const stepText = `${String(index + 1)} / ${String(total)}`
  const isLast = index === total - 1

  const ask = (prompt: string) => {
    finish()
    onAskBerga?.(prompt)
  }

  return (
    <>
      <UiSpotlight
        target={step.target}
        label={step.railLabel}
        stepText={stepText}
        onDismiss={finish}
      />

      <section
        aria-label={t('Quick guide')}
        data-berga-visual-guide=""
        className="my-3 rounded-xl border border-line-control bg-surface-raised p-4 text-left"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Compass className="size-4 shrink-0 text-secondary" strokeWidth={1.8} aria-hidden />
            <span aria-live="polite" className="text-[12px] font-medium text-tertiary">
              {t('Quick guide · {current} of {total}', { current: index + 1, total })}
            </span>
          </div>
          <Button
            size="xs"
            variant="ghost"
            onClick={finish}
            className="text-tertiary hover:text-primary"
          >
            <X className="size-3.5" strokeWidth={2} aria-hidden />
            {t('Skip guide')}
          </Button>
        </div>

        <div className="mt-2 space-y-1">
          <h3 className="text-[14px] font-semibold text-primary">{step.title}</h3>
          <p className="text-[13px] leading-relaxed text-secondary">{step.description}</p>
        </div>

        <div className="mt-3">
          <VisualGuidePreview stop={step.target} />
        </div>

        {step.quickAsks && step.quickAsks.length > 0 && onAskBerga && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {step.quickAsks.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => ask(prompt)}
                className="rounded-full border border-line-control bg-surface-muted px-2.5 py-1 text-[12px] font-medium text-secondary transition-colors hover:bg-state-hover hover:text-primary"
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-line-control pt-3">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {stops.map((item, i) => (
              <span
                key={item.target}
                className={
                  i === index
                    ? 'h-1.5 w-4 rounded-full bg-action-primary'
                    : 'size-1.5 rounded-full bg-line-control'
                }
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {index > 0 && (
              <Button size="xs" variant="ghost" onClick={() => setIndex((i) => Math.max(0, i - 1))}>
                <ChevronLeft className="size-3.5" aria-hidden />
                {t('Back')}
              </Button>
            )}
            {isLast ? (
              <Button size="xs" onClick={finish}>
                {t('Done')}
              </Button>
            ) : (
              <Button size="xs" onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}>
                {t('Next')}
                <ChevronRight className="size-3.5" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </section>
    </>
  )
}
