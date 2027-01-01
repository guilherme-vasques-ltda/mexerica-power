// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { shortTime } from './labels'

import type { TowerRow } from './tower-model'

export function ReportCard({ row }: { row: TowerRow }) {
  return (
    <section
      aria-label={t('Latest report')}
      className="rounded-lg border border-line-control/70 bg-surface-raised p-3"
    >
      <h3 className="text-[12px] font-semibold text-secondary">
        {t('Latest report')}
        {row.reportedAt && (
          <span className="font-normal text-tertiary"> · {shortTime(row.reportedAt)}</span>
        )}
      </h3>
      <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-primary">
        {row.summary}
      </p>
    </section>
  )
}
