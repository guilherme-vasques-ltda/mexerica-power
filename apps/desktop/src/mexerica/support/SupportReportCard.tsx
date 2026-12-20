import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import {
  appName,
  hasFix,
  supportCardReportId,
  supportImagesReady,
  supportReady,
  supportRedactionReady,
} from '../../../shared/mexerica/support'
import { ScreenshotPicker } from './ScreenshotPicker'
import { screenshotBudget } from './screenshots'
import { reportKey, useSupportCapabilities, useSupportFacts, useSupportReport } from './use-support'

import type { SupportFacts, SupportReport } from '../../../shared/mexerica/support'
import type { Screenshot } from './screenshots'

const PRE = 'max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-[13px] text-main'

const PLATFORM = { macos: 'macOS', windows: 'Windows', linux: 'Linux' } as const

/** Where a sent report stands, as the team moved it in Management. */
function progress(report: SupportReport, client: string | null): string {
  const state = report.progress

  if (state?.state === 'in_review') return t('The Mexerica team is looking into it.|support report')
  if (state?.state !== 'resolved') return t('Received by the Mexerica team.|support report')
  if (!state.fixedIn) return t('Resolved by the Mexerica team.|support report')

  return hasFix(client, state.fixedIn)
    ? t('Fixed in version {version}. Your app already has it: try again.|support report', {
        version: state.fixedIn,
      })
    : t('Fixed in version {version}. Update the app to get it.|support report', {
        version: state.fixedIn,
      })
}

function outcome(report: SupportReport, client: string | null): string | null {
  switch (report.status) {
    case 'sent':
      return [
        t('Sent to the Mexerica team.|support report'),
        report.images
          ? t('Screenshots sent: {count}.|support report', { count: report.images })
          : null,
        report.progress ? progress(report, client) : null,
      ]
        .filter(Boolean)
        .join(' ')
    case 'dismissed':
      return t('Dismissed. Nothing was sent.|support report')
    case 'expired':
      return t('This card expired. Nothing was sent.|support report')
    case 'proposed':
      return null
  }
}

/** The card a report part draws, once the server announces reports and returns this one. */
export function SupportReportToolPart({ part }: { part: { input?: unknown } }) {
  const id = supportCardReportId(part.input)
  const capabilities = useSupportCapabilities()
  const ready = supportReady(capabilities)
  const report = useSupportReport(id ?? '', ready && id !== null).data
  const facts = useSupportFacts()

  if (!id || !ready || !report) return null

  return (
    <SupportReportCard
      report={report}
      facts={facts}
      images={supportImagesReady(capabilities)}
      cleaned={supportRedactionReady(capabilities)}
    />
  )
}

/** The card's title and what it promises about what leaves. */
function CardHeading({ cleaned }: { cleaned: boolean }) {
  return (
    <div>
      <h3 className="text-[16px] font-semibold leading-[23px] tracking-[-0.01em] text-main">
        {t('Send to the Mexerica team|support report')}
      </h3>
      <p className="text-[12.5px] text-secondary">
        {t(
          'This is exactly what will be sent. Secrets and personal data were hidden.|support report',
        )}
      </p>
      {cleaned && (
        <p className="text-[12.5px] text-secondary">
          {t(
            'Your name in folder paths, passwords in links and keys are removed automatically.|support report',
          )}
        </p>
      )}
    </div>
  )
}

/**
 * Exactly what would leave, as the server keeps it, with the app facts Send adds. Only Send sends
 * it, with this person's own session; nothing leaves on its own.
 */
export function SupportReportCard({
  report,
  facts,
  images = false,
  cleaned,
}: {
  report: SupportReport
  facts: SupportFacts | undefined
  /** Whether the server takes screenshots with a send. */
  images?: boolean
  /** Whether the server removed personal folder names, sign-ins in links and keys. */
  cleaned: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [shots, setShots] = useState<Screenshot[]>([])
  const expired = report.status === 'proposed' && new Date(report.expiresAt) <= new Date()
  const settled = outcome(
    expired ? { ...report, status: 'expired' } : report,
    facts?.client ?? null,
  )
  const app = [appName(facts?.client ?? null), facts ? PLATFORM[facts.platform] : null]
    .filter(Boolean)
    .join(' · ')

  const decide = async (decision: 'send' | 'dismiss') => {
    const marked =
      decision === 'send' ? shots.filter((shot) => shot.marked).map((shot) => shot.base64) : []

    setBusy(true)
    try {
      queryClient.setQueryData(
        reportKey(report.id),
        marked.length > 0
          ? await window.api.mexericaSupportDecide(report.id, decision, marked)
          : await window.api.mexericaSupportDecide(report.id, decision),
      )
    } catch (err) {
      toast.apiError(t('Could not send this report|support report'), err)
      void queryClient.invalidateQueries({ queryKey: reportKey(report.id) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-line-control bg-surface-raised px-4 pb-3 pt-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <CardHeading cleaned={cleaned} />
      <div className="rounded-lg border border-main px-3 py-2.5">
        <div className="text-[11.5px] text-tertiary">
          {report.kind === 'feature' ? t('Request|support report') : t('Defect|support report')}
        </div>
        <div className="text-[14px] font-medium text-main">{report.title}</div>
        <p className={`mt-1 ${PRE}`}>{report.description}</p>
        {report.steps && (
          <>
            <div className="mt-2 text-[11.5px] font-medium text-tertiary">
              {t('Steps|support report')}
            </div>
            <p className={PRE}>{report.steps}</p>
          </>
        )}
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
          <dt className="text-tertiary">{t('App|support report')}</dt>
          <dd className="text-main">{app || '—'}</dd>
          {report.runtime && (
            <>
              <dt className="text-tertiary">{t('Engine|support report')}</dt>
              <dd className="text-main">{report.runtime}</dd>
            </>
          )}
        </dl>
      </div>
      {images && !settled && (
        <ScreenshotPicker
          shots={shots}
          budget={screenshotBudget(new TextEncoder().encode(JSON.stringify(report)).length)}
          disabled={busy}
          onChange={setShots}
        />
      )}
      {settled ? (
        <p className="text-[13px] text-main">{settled}</p>
      ) : (
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void decide('dismiss')}
          >
            {t('Dismiss|support report')}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void decide('send')}>
            {t('Send|support report')}
          </Button>
        </div>
      )}
    </div>
  )
}
