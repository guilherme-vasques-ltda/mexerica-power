import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { quotaRows } from '../../lib/runtimeQuota'
import { SectionHeader } from '../../views/settings/shared'

import { DefaultModelPicker } from './DefaultModelPicker'
import { PiConnectionList } from './PiConnectionViews'
import { useConnectionOrder } from './useConnectionOrder'

import type { PiConnections } from '../../../shared/mexerica/pi-connections'
import type { RuntimeQuota } from '../../types/runtime'
import type { ReactNode } from 'react'

/** One connection of this computer: a key, Mexerica AI or a signed-in subscription. */
export type ConnectionRow = {
  runtimeId: string
  label: string
  detail: string
  logo: ReactNode
  eligibility: 'loading' | 'error' | 'unavailable' | 'ready'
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

function Row({
  row,
  quota,
  lead,
  actions,
}: {
  row: ConnectionRow
  quota?: RuntimeQuota
  lead?: ReactNode
  actions: ReactNode
}) {
  const body = (
    <>
      {row.logo}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-main">{row.label}</span>
        {row.detail && <span className="block truncate text-xs text-tertiary">{row.detail}</span>}
      </span>
      <Limits quota={quota} />
    </>
  )

  return (
    <li className="flex items-center gap-1 pr-2">
      <span className="w-7 shrink-0 text-right text-xs tabular-nums text-tertiary">{lead}</span>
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
      <span className="flex shrink-0 items-center">{actions}</span>
    </li>
  )
}

const LIST = 'divide-y divide-line-control overflow-hidden rounded-lg border border-line-control'

/** The first page of Connect your AI: every connection, in the order conversations move along. */
export function ConnectionList({
  rows,
  inventory = 'success',
  quotas,
  canAdd,
  teamId,
  saving,
  bare,
  pi,
  empty,
  notice,
  onAdd,
  onPi,
}: {
  rows: ConnectionRow[]
  inventory?: 'pending' | 'error' | 'success'
  quotas: ReadonlyMap<string, RuntimeQuota>
  canAdd: boolean
  teamId?: string
  saving: boolean
  bare: boolean
  /** With an agent of its own here, new keys go to its file, not to the credential store. */
  pi?: PiConnections
  empty: boolean
  notice: ReactNode
  onAdd: () => void
  onPi?: (id: string) => void
}) {
  const byId = new Map(rows.map((row) => [row.runtimeId, row]))
  const ids = rows.map((row) => row.runtimeId)
  const { order, outside, move, leave, join, ready, linked, ...state } = useConnectionOrder(
    teamId,
    ids,
  )
  const pick = (list: string[]) => list.flatMap((id) => byId.get(id) ?? [])
  const shown = pick(order)
  const left = pick(outside)
  const idle = ready && !saving && !state.saving
  const canOrder = idle && shown.length > 1

  return (
    <>
      {!bare && (
        <SectionHeader
          title={t('Connect your AI')}
          description={
            pi?.runtimeId
              ? t(
                  'Choose where your AI is. You can have more than one connection to the same provider.',
                )
              : t(
                  'Pick an AI and paste its key. Your Bots on this computer can then use it. The key is tested before it is saved and kept only in this computer’s secure credential store.',
                )
          }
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
          <ol aria-label={t('Connections')} className={LIST}>
            {shown.map((row, index) => (
              <Row
                key={row.runtimeId}
                row={row}
                quota={quotas.get(row.runtimeId)}
                lead={index + 1}
                actions={
                  shown.length > 1 && (
                    <>
                      {linked && (
                        <Button
                          size="sm"
                          variant="ghost"
                          type="button"
                          aria-label={t('Remove {name} from the order', { name: row.label })}
                          disabled={!idle}
                          onClick={() => void leave(row.runtimeId)}
                        >
                          {t('Remove from order')}
                        </Button>
                      )}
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
                    </>
                  )
                }
              />
            ))}
          </ol>
        )}
        {shown.length > 1 && (
          <p className="text-xs text-secondary">
            {t(
              'When one connection runs out, goes offline or fails, the conversation moves to the next one. This order applies to the whole team; changing an AI’s fallback anywhere else changes it here too.',
            )}
          </p>
        )}
        {left.length > 0 && (
          <section className="space-y-2" aria-label={t('Not in the order')}>
            <h3 className="text-[13px] font-medium text-main">{t('Not in the order')}</h3>
            <p className="text-xs text-secondary">
              {t('A conversation does not move to these when another connection runs out.')}
            </p>
            <ul className={LIST}>
              {left.map((row) => (
                <Row
                  key={row.runtimeId}
                  row={row}
                  quota={quotas.get(row.runtimeId)}
                  actions={
                    <Button
                      size="sm"
                      variant="ghost"
                      type="button"
                      aria-label={t('Add {name} to the order', { name: row.label })}
                      disabled={!idle}
                      onClick={() => void join(row.runtimeId)}
                    >
                      {t('Add to order')}
                    </Button>
                  }
                />
              ))}
            </ul>
          </section>
        )}
        {empty && inventory === 'success' && (
          <p className="text-xs text-secondary">{t('No AI connected yet.')}</p>
        )}
        {teamId && (rows.length > 0 || empty) && (
          <DefaultModelPicker key={teamId} teamId={teamId} rows={rows} inventory={inventory} />
        )}
      </div>
      {pi && onPi && <PiConnectionList connections={pi.connections} onOpen={onPi} />}
    </>
  )
}
