// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { PanelRight } from 'lucide-react'
import { Suspense, lazy, memo, useState } from 'react'

import { t } from '../../i18n'
import { BotMotion } from '../../mexerica/chat/BotMotion'
import { DataTable } from '../../mexerica/chat-ui/DataTable'
import { Button } from '../ui/button'

import type { ChartPayload } from './chartPayload'

const ChartPlot = lazy(() => import('../ChartPlot').then((m) => ({ default: m.ChartPlot })))

/** Self-contained chart card used inside Agent messages. */
export const Chart = memo(
  ({
    payload,
    onOpen,
  }: {
    payload: ChartPayload
    /** Open it in a dock tab. */ onOpen?: () => void
  }) => {
    const { title, description, xKey, series, data } = payload
    const [table, setTable] = useState(false)

    return (
      <div className="my-2 overflow-hidden rounded-lg border border-line-control bg-surface-muted px-3 pt-3 pb-1.5">
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 basis-36 break-words">
            <div className="text-[13.5px] font-semibold text-main">{title}</div>
            {description && <div className="text-[12px] text-tertiary">{description}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={t('Show')}
              className="inline-flex rounded-xl bg-surface-sunken p-0.5"
            >
              <Button
                size="xs"
                variant={table ? 'ghost' : 'secondary'}
                aria-pressed={!table}
                onClick={() => setTable(false)}
              >
                {t('Chart')}
              </Button>
              <Button
                size="xs"
                variant={table ? 'secondary' : 'ghost'}
                aria-pressed={table}
                onClick={() => setTable(true)}
              >
                {t('Table')}
              </Button>
            </div>
            {onOpen && (
              <Button size="xs" variant="ghost" onClick={onOpen} title={t('Open beside the chat')}>
                {t('Open')}
                <PanelRight className="size-3" strokeWidth={1.75} />
              </Button>
            )}
          </div>
        </div>
        {table ? (
          <DataTable
            block={{
              v: 1,
              type: 'data-table',
              props: {
                columns: [
                  { key: xKey, label: t('Category'), type: 'text' },
                  ...series.map(({ key, label }) => ({
                    key,
                    label: label || key,
                    type: 'number' as const,
                  })),
                ],
                rows: data,
              },
            }}
          />
        ) : (
          <Suspense
            fallback={
              <div
                role="status"
                className="flex h-56 items-center justify-center gap-2 text-[12.5px] text-secondary"
              >
                <BotMotion state="loading" />
                {t('Loading…')}
              </div>
            }
          >
            <ChartPlot payload={payload} />
          </Suspense>
        )}
      </div>
    )
  },
)

Chart.displayName = 'Chart'
