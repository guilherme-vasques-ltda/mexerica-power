import { Collapsible } from '@base-ui/react/collapsible'
import { Globe, Hand, Maximize2, Play } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { stepLabel } from './activityLabels'
import { BrowserFrame } from './BrowserFrame'
import { browserPreview, useBrowserLive } from './useBrowserLive'

import type { ReactNode } from 'react'
import type { BrowserStep } from './replyActivity'
import type { BrowserScope } from './useBrowserLive'

type Source = 'local' | 'managed' | 'unknown'

export function BrowserReply({
  scope,
  steps,
  operation,
  active,
}: {
  scope?: BrowserScope
  steps: BrowserStep[]
  operation?: string
  active: boolean
}) {
  const latest = steps.at(-1)

  if (latest?.mode === 'managed')
    return <BrowserActivity steps={steps} source="managed" active={active} domain={latest.domain} />
  if (scope && operation && latest?.mode === 'local' && latest.operation === operation)
    return (
      <LocalBrowserReply
        key={operation}
        {...scope}
        steps={steps}
        operation={operation}
        active={active}
      />
    )

  return <BrowserActivity steps={steps} source="unknown" active={active} />
}

function LocalBrowserReply({
  team,
  session,
  steps,
  operation,
  active,
}: BrowserScope & { steps: BrowserStep[]; operation: string; active: boolean }) {
  const { tabs, refresh, run, failed, busy } = useBrowserLive({ team, session, operation })
  const [enlarged, setEnlarged] = useState(false)
  const enabled = browserPreview.use()
  const only = tabs.length === 1 ? tabs[0] : undefined
  const tab = only?.execution?.operation === operation ? only : undefined
  const turn = tab?.execution?.turn

  // After the run, only an outstanding local handoff still offers controls.
  if (!tab || !turn || (!active && !tab.paused))
    return (
      <BrowserActivity steps={steps} source="unknown" active={active}>
        {failed && active && (
          <Button size="xs" variant="ghost" onClick={() => void refresh()}>
            {t('Reload preview')}
          </Button>
        )}
      </BrowserActivity>
    )

  const showImage =
    active && enabled && tab.previewAllowed === true && !tab.paused && !busy && !tab.dockVisible
  const last = steps.at(-1)

  return (
    <BrowserActivity
      steps={steps}
      source="local"
      active={active}
      paused={tab.paused}
      compact={tab.dockVisible}
      enlarged={enlarged}
      origin={tab.origin}
      preview={
        showImage &&
        last?.state !== 'failed' && (
          <BrowserFrame
            key={JSON.stringify([turn, tab.id, tab.origin, tab.captureRevision])}
            reply
            enlarged={enlarged}
            team={team}
            session={session}
            tab={tab}
          />
        )
      }
      controls={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={Boolean(busy)}
            onClick={() => void run(tab.id, tab.paused ? 'resume' : 'pause', turn)}
          >
            {tab.paused ? (
              <Play aria-hidden className="size-3.5" />
            ) : (
              <Hand aria-hidden className="size-3.5" />
            )}
            {tab.paused ? t('Hand back to the Bot') : t('Take over')}
          </Button>
          {!tab.dockVisible && !tab.paused && (
            <Button
              size="sm"
              variant="ghost"
              className="hidden min-[760px]:inline-flex"
              disabled={Boolean(busy)}
              onClick={() => void run(tab.id, 'open', turn)}
            >
              <Maximize2 aria-hidden className="size-3.5" />
              {t('Expand')}
            </Button>
          )}
          {showImage && (
            <Button
              size="sm"
              variant="ghost"
              className="min-[760px]:hidden"
              aria-expanded={enlarged}
              onClick={() => setEnlarged(!enlarged)}
            >
              {enlarged ? t('Collapse') : t('Expand')}
            </Button>
          )}
          {!tab.dockVisible && !tab.paused && (
            <div className="ms-auto flex items-center gap-2 text-secondary">
              <span aria-hidden>{t('Live preview')}</span>
              <Switch label={t('Live preview')} checked={enabled} onChange={browserPreview.set} />
            </div>
          )}
        </div>
      }
    />
  )
}

function phase(steps: BrowserStep[], active: boolean) {
  const state = steps.at(-1)?.state

  if (state === 'failed') return t('Failed')
  if (active) return state === 'approval' ? t('Waiting for approval') : t('Working')

  return state === 'done' ? t('Completed') : t('Stopped')
}

/** Managed activity can supply display data. The control surface belongs to the local adapter. */
export function BrowserActivity({
  steps,
  source,
  active,
  origin,
  domain: trustedDomain,
  paused,
  compact,
  enlarged,
  preview,
  controls,
  children,
}: {
  steps: BrowserStep[]
  source: Source
  active: boolean
  origin?: string
  domain?: string
  paused?: boolean
  compact?: boolean
  enlarged?: boolean
  preview?: ReactNode
  controls?: ReactNode
  children?: ReactNode
}) {
  const [review, setReview] = useState(false)
  const expanded = (active || (source === 'local' && paused)) && !compact
  const status = paused && source === 'local' ? t('You’re in control') : phase(steps, active)
  const site = source === 'unknown' ? undefined : URL.parse(origin ?? '')
  const domain =
    trustedDomain ?? (site && /^(https?):$/u.test(site.protocol) ? site.hostname : undefined)
  const heading = (
    <>
      <Globe aria-hidden className="size-4 shrink-0 text-link" />
      <span className="font-semibold text-main">{t('Bot browser')}</span>
      <span className="text-secondary" role="status">
        {status}
      </span>
    </>
  )

  return (
    <Collapsible.Root
      open={expanded || review}
      onOpenChange={setReview}
      className={`my-2 w-full rounded-xl border border-line-control bg-surface-panel p-3 text-[13px] ${enlarged ? 'min-[760px]:max-w-[30rem]' : 'max-w-[30rem]'}`}
    >
      {expanded ? (
        <div className="flex flex-wrap items-center gap-2">{heading}</div>
      ) : (
        <Collapsible.Trigger
          render={
            <Button
              size="sm"
              variant="ghost"
              className="h-auto min-h-8 flex-wrap justify-start whitespace-normal px-1 text-start"
            />
          }
        >
          {heading}
        </Collapsible.Trigger>
      )}
      <Collapsible.Panel className="flex flex-col gap-2 pt-2 text-secondary">
        {source !== 'unknown' && (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-tertiary">
              {source === 'local' ? t('This computer') : t('Cloud')}
            </span>
            {domain && (
              <bdi dir="ltr" className="break-all">
                {domain}
              </bdi>
            )}
          </div>
        )}
        {expanded && source !== 'unknown' && !paused && preview}
        {paused && source === 'local' && (
          <p>{t('The Bot can’t see or use this tab until you hand back control.')}</p>
        )}
        <ol className="list-decimal space-y-0.5 ps-5">
          {steps.slice(-7).map((step, index) => (
            <li key={`${step.operation}:${index}`}>
              {stepLabel(step.action) ?? t('Bot browser')}
              {step.state === 'failed' && <span className="text-tertiary"> · {t('Failed')}</span>}
            </li>
          ))}
        </ol>
        {children}
      </Collapsible.Panel>
      {source === 'local' && controls && !compact && <div className="pt-2">{controls}</div>}
    </Collapsible.Root>
  )
}
