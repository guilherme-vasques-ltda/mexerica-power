import clsx from 'clsx'
import { Download, Loader2, Zap } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { RANGE_LABEL } from './shared'

import type { Range, Scope, Tab } from './shared'

const pill = (active: boolean) =>
  clsx(
    'rounded-full px-2.5 py-1 text-[12px] transition-colors',
    active ? 'bg-surface-sunken text-main' : 'text-tertiary hover:text-secondary',
  )

export function AuditFilterControls({
  tab,
  setTab,
  scope,
  setScope,
  mutationsOnly,
  setMutationsOnly,
  range,
  setRange,
  setSelectedSessionIds,
  mcp,
}: {
  tab: Tab
  setTab: (tab: Tab) => void
  scope: Scope
  setScope: (scope: Scope) => void
  mutationsOnly: boolean
  setMutationsOnly: (update: (v: boolean) => boolean) => void
  range: Range
  setRange: (range: Range) => void
  setSelectedSessionIds: (ids: Set<string>) => void
  /** The MCP calls tab's own filters; absent while the server does not offer the tab. */
  mcp?: {
    servers: { id: string; label: string }[]
    serverId: string
    setServerId: (id: string) => void
    failuresOnly: boolean
    setFailuresOnly: (value: boolean) => void
  }
}) {
  return (
    <>
      <div className="flex items-center gap-1">
        {(['conversations', 'events', ...(mcp ? (['mcp'] as const) : [])] as const).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id)
              if (id !== 'conversations') setSelectedSessionIds(new Set())
            }}
            className={pill(tab === id)}
          >
            {id === 'conversations'
              ? t('Tasks')
              : id === 'events'
                ? t('All events')
                : t('MCP calls')}
          </button>
        ))}
      </div>
      <div className="mx-1 h-4 w-px bg-surface-sunken" />
      {tab === 'mcp' && mcp ? (
        <>
          {mcp.servers.length > 1 && (
            <>
              <AppSelect
                value={mcp.serverId}
                onValueChange={mcp.setServerId}
                options={[
                  { value: '', label: t('All servers') },
                  ...mcp.servers.map((server) => ({ value: server.id, label: server.label })),
                ]}
                ariaLabel={t('Server')}
                className="w-40"
                size="sm"
              />
              <div className="mx-1 h-4 w-px bg-surface-sunken" />
            </>
          )}
          <button
            type="button"
            onClick={() => mcp.setFailuresOnly(!mcp.failuresOnly)}
            aria-pressed={mcp.failuresOnly}
            className={clsx(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] transition-colors',
              mcp.failuresOnly
                ? 'bg-status-warning/15 text-status-warning'
                : 'text-tertiary hover:text-secondary',
            )}
          >
            {t('Failures only')}
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-1">
            {(['team', 'mine'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setScope(s)
                  setSelectedSessionIds(new Set())
                }}
                className={pill(scope === s)}
              >
                {s === 'team' ? t('Team') : t('Mine')}
              </button>
            ))}
          </div>
          <div className="mx-1 h-4 w-px bg-surface-sunken" />
          <button
            type="button"
            onClick={() => {
              setMutationsOnly((v) => !v)
              setSelectedSessionIds(new Set())
            }}
            className={clsx(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] transition-colors',
              mutationsOnly
                ? 'bg-status-warning/15 text-status-warning'
                : 'text-tertiary hover:text-secondary',
            )}
            title={t('Only mutations (skill changes, bash, outbound messages)')}
          >
            <Zap className="h-3 w-3" strokeWidth={2} />
            {t('Mutations only')}
          </button>
        </>
      )}
      <div className="mx-1 h-4 w-px bg-surface-sunken" />
      <AppSelect
        value={range}
        onValueChange={(value) => {
          setRange(value as Range)
          setSelectedSessionIds(new Set())
        }}
        options={(Object.keys(RANGE_LABEL) as Range[]).map((value) => ({
          value,
          label: RANGE_LABEL[value],
        }))}
        ariaLabel={t('Time range')}
        className="w-32"
        size="sm"
      />
    </>
  )
}

export function AuditExportButton({
  exporting,
  onExport,
}: {
  exporting: boolean
  onExport: () => void
}) {
  return (
    <Button
      variant="primary"
      size="sm"
      disabled={exporting}
      onClick={onExport}
      className="h-7 flex-shrink-0 gap-1.5 px-2.5 text-[12px]"
      title={t(
        'Export a verifiable compliance evidence package for everything matching the current filters',
      )}
    >
      {exporting ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
      ) : (
        <Download className="h-3.5 w-3.5" strokeWidth={2} />
      )}
      {exporting ? t('Exporting…') : t('Export all')}
    </Button>
  )
}
