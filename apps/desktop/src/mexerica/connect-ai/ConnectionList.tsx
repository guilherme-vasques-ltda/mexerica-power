import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { quotaRows } from '../../lib/runtimeQuota'
import { SectionHeader } from '../../views/settings/shared'

import { DefaultModelPicker } from './DefaultModelPicker'
import { useConnectionOrder } from './useConnectionOrder'

import type { RuntimeQuota } from '../../types/runtime'
import type { ReactNode } from 'react'

/** One connection of this computer: a key, Mexerica AI or a signed-in subscription. */
export type ConnectionRow = {
  runtimeId: string
  label: string
  detail: string
  logo: ReactNode
  /** Opens its page; a subscription is managed from Add connection. */
  open?: () => void
}

function Limits({ quota }: { quota?: RuntimeQuota }) {
  const rows = quotaRows(quota)

  if (!rows.length) return null

  return (
    <span className="flex shrink-0 gap-3 text-xs tabular-nums text-tertiary">
      {rows.map(({ name, window }) => (
        <span key={name}>
          {t('{name}: {left}% left', {
            name,
            left: Math.max(0, Math.round(100 - window.usedPercent)),
          })}
        </span>
      ))}
    </span>
  )
}

/** The first page of Connect your AI: every connection, in the order conversations move along. */
export function ConnectionList({
  rows,
  quotas,
  canAdd,
  teamId,
  saving,
  bare,
  empty,
  notice,
  onAdd,
}: {
  rows: ConnectionRow[]
  quotas: ReadonlyMap<string, RuntimeQuota>
  canAdd: boolean
  teamId?: string
  saving: boolean
  bare: boolean
  empty: boolean
  notice: ReactNode
  onAdd: () => void
}) {
  const byId = new Map(rows.map((row) => [row.runtimeId, row]))
  const {
    order,
    move,
    ready,
    saving: ordering,
  } = useConnectionOrder(
    teamId,
    rows.map((row) => row.runtimeId),
  )
  const shown = order.map((id) => byId.get(id)).filter((row) => row !== undefined)
  const canOrder = ready && shown.length > 1 && !saving && !ordering

  return (
    <>
      {!bare && (
        <SectionHeader
          title={t('Connect your AI')}
          description={t(
            'Pick an AI and paste its key. Your Bots on this computer can then use it. The key is tested before it is saved and kept only in this computer’s secure credential store.',
          )}
        />
      )}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-main">{t('Your connections')}</h2>
          {canAdd && (
            <Button size="sm" type="button" disabled={saving} onClick={onAdd}>
              {t('Add connection')}
            </Button>
          )}
        </div>
        {notice}
        {shown.length > 0 && (
          <ol
            aria-label={t('Connections')}
            className="divide-y divide-line-control overflow-hidden rounded-lg border border-line-control"
          >
            {shown.map((row, index) => {
              const body = (
                <>
                  {row.logo}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-main">
                      {row.label}
                    </span>
                    {row.detail && (
                      <span className="block truncate text-xs text-tertiary">{row.detail}</span>
                    )}
                  </span>
                  <Limits quota={quotas.get(row.runtimeId)} />
                </>
              )

              return (
                <li key={row.runtimeId} className="flex items-center gap-1 pr-2">
                  <span className="w-7 shrink-0 text-right text-xs tabular-nums text-tertiary">
                    {index + 1}
                  </span>
                  {row.open ? (
                    <button
                      type="button"
                      onClick={row.open}
                      className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5 text-left hover:bg-state-hover"
                    >
                      {body}
                      <ChevronRight className="h-4 w-4 shrink-0 text-tertiary" aria-hidden />
                    </button>
                  ) : (
                    <div className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2.5">{body}</div>
                  )}
                  {shown.length > 1 && (
                    <span className="flex shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        type="button"
                        aria-label={t('Move {name} up', { name: row.label })}
                        disabled={!canOrder || index === 0}
                        onClick={() => void move(index, -1)}
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        type="button"
                        aria-label={t('Move {name} down', { name: row.label })}
                        disabled={!canOrder || index === shown.length - 1}
                        onClick={() => void move(index, 1)}
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        )}
        {shown.length > 1 && (
          <p className="text-xs text-secondary">
            {t(
              'When one connection runs out, goes offline or fails, the conversation moves to the next one. This order applies to the whole team; changing an AI’s fallback anywhere else changes it here too.',
            )}
          </p>
        )}
        {empty && <p className="text-xs text-secondary">{t('No AI connected yet.')}</p>}
        {teamId && rows.length > 0 && <DefaultModelPicker teamId={teamId} rows={rows} />}
      </div>
    </>
  )
}
