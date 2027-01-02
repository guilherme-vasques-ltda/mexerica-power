import { Globe, Hand, LockKeyhole, PanelRightOpen, Play, X } from 'lucide-react'
import { useLayoutEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { stepLabel } from './activityLabels'
import { BrowserFrame } from './BrowserFrame'
import { browserPreview as preview, useBrowserLive } from './useBrowserLive'

import type { BrowserLiveTab as LiveTab } from '../../../shared/mexerica/browser-profiles'
import type { BrowserScope } from './useBrowserLive'

type Props = BrowserScope & {
  dockTab?: string
  onControl?: (human: boolean) => void
  name?: string
  onDrawn?: () => (() => void) | undefined
  legacyOnly?: true
  hidePreview?: boolean
  pausedOnly?: boolean
}

export function BrowserLive(props: Props) {
  return <DockBrowser key={JSON.stringify([props.team, props.session])} {...props} />
}

/** The same handoff remains available above the page when the chat is out of sight. */
export function BrowserTabControls({
  team,
  session,
  dockTab,
  onControl,
}: {
  onControl?: (human: boolean) => void
  team: string
  session?: string | null
  dockTab: string
}) {
  return session && dockTab ? (
    <BrowserLive team={team} session={session} dockTab={dockTab} onControl={onControl} />
  ) : null
}

function TabTitle({ tab }: { tab: LiveTab }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[13px]">
      <bdi className="truncate font-semibold text-main">{tab.profile}</bdi>
      {tab.origin && (
        <>
          <span aria-hidden>·</span>
          <bdi dir="ltr" className="truncate">
            {tab.origin}
          </bdi>
        </>
      )}
    </span>
  )
}

function DockBrowser({
  session,
  team,
  name,
  dockTab,
  onControl,
  onDrawn,
  legacyOnly,
  hidePreview,
  pausedOnly,
}: Props) {
  const { tabs, failed, busy, refresh, run } = useBrowserLive({
    session,
    team,
    legacyOnly,
    suspendList: pausedOnly,
  })
  const [selection, select] = useState<number>()
  const enabled = preview.use()
  const current = pausedOnly ? tabs.filter((item) => item.paused) : tabs
  const tab = dockTab
    ? current.find((item) => item.dockTab === dockTab)
    : (current.find((item) => item.id === selection) ?? current.at(-1))
  const show = Boolean(
    tab && !dockTab && !tab.paused && tab.previewAllowed !== false && enabled && !hidePreview,
  )
  const present = Boolean(tab)
  const interactive = Boolean(tab?.paused && !failed && !busy)

  useLayoutEffect(() => {
    onControl?.(interactive)

    return () => onControl?.(false)
  }, [interactive, onControl])

  useLayoutEffect(() => {
    if (present) return onDrawn?.()
  }, [present, show, onDrawn])

  if (failed && !pausedOnly)
    return (
      <Button size="xs" variant="ghost" onClick={() => void refresh()}>
        {t('Reload preview')}
      </Button>
    )
  if (!tab) return null

  const ownership = (
    <Button
      size="sm"
      variant={tab.paused ? 'primary' : 'secondary'}
      disabled={Boolean(busy)}
      onClick={() => void run(tab.id, tab.paused ? 'resume' : 'pause')}
    >
      {tab.paused ? (
        <Play aria-hidden className="size-3.5" />
      ) : (
        <Hand aria-hidden className="size-3.5" />
      )}
      {tab.paused ? t('Hand back to the Bot') : t('Take over')}
    </Button>
  )
  const status = tab.paused ? t('You’re in control') : t('Bot browser')

  if (dockTab || pausedOnly)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-panel px-3 py-1.5 text-xs text-secondary">
        <span role="status">{status}</span>
        <div className="flex flex-wrap items-center gap-2">
          {ownership}
          {pausedOnly && (
            <IconButton
              size="sm"
              label={t('Close tab')}
              icon={<X />}
              disabled={Boolean(busy)}
              onClick={() => void run(tab.id, 'stop')}
            />
          )}
        </div>
      </div>
    )

  const step = stepLabel(tab.step)

  return (
    <section
      aria-label={t('Bot browser')}
      className="my-2 flex w-full max-w-[30rem] flex-col gap-2 rounded-xl border border-line-control bg-surface-raised p-3 text-xs text-secondary"
    >
      <div className="flex items-center gap-2">
        <Globe aria-hidden className="size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex gap-1.5 text-tertiary">
            <bdi className="truncate">{name || t('Bot browser')}</bdi>
            <span aria-hidden>·</span>
            <span className="shrink-0">{t('This computer')}</span>
          </div>
          {tabs.length > 1 ? (
            <AppSelect
              size="sm"
              ariaLabel={t('Browser tabs')}
              value={String(tab.id)}
              onValueChange={(value) => select(Number(value))}
              disabled={Boolean(busy)}
              className="mt-1"
              options={tabs.map((item, i) => ({
                value: String(item.id),
                label: (
                  <span className="flex min-w-0 items-center gap-1.5">
                    {i + 1}. <TabTitle tab={item} />
                  </span>
                ),
              }))}
            />
          ) : (
            <TabTitle tab={tab} />
          )}
        </div>
        <IconButton
          size="sm"
          label={t('Close tab')}
          icon={<X />}
          disabled={Boolean(busy)}
          onClick={() => void run(tab.id, 'stop')}
        />
      </div>
      {tab.paused ? (
        <div className="flex items-center gap-2 py-2" role="status">
          <LockKeyhole aria-hidden className="size-4 shrink-0" />
          {t('The Bot can’t see or use this tab until you hand back control.')}
        </div>
      ) : (
        <>
          {show && busy !== 'pause' && busy !== 'stop' && (
            <BrowserFrame
              key={JSON.stringify([tab.id, tab.origin, tab.captureRevision])}
              session={session}
              team={team}
              tab={tab}
              legacyOnly={legacyOnly}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {step && (
              <span>
                {t('Last step')} · {step}
              </span>
            )}
            {!hidePreview && (
              <div className="ms-auto flex items-center gap-2">
                {t('Live preview')}
                <Switch label={t('Live preview')} checked={enabled} onChange={preview.set} />
              </div>
            )}
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          size="sm"
          variant="ghost"
          disabled={Boolean(busy)}
          onClick={() => void run(tab.id, 'open')}
        >
          <PanelRightOpen aria-hidden className="size-3.5 rtl:-scale-x-100" />
          {t('Open tab')}
        </Button>
        {ownership}
      </div>
    </section>
  )
}
