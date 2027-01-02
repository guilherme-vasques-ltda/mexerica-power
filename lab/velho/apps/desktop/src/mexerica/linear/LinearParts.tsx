import { linearError } from '../../../shared/mexerica/linear'
import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'

import { linearDescription, linearErrorText } from './copy'
import { LinearLogo } from './LinearLogo'

/** The page when the list could not be read: a sentence and Try again in place of the accounts. */
export function LinearLoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const reason = linearError(parseAtlasError(error).code)
  const text = reason === 'failed' ? t('Linear could not be loaded.') : linearErrorText(reason)

  return (
    <ConnectorAccountsPage
      logo={<LinearLogo size={40} />}
      smallLogo={<LinearLogo size={28} />}
      name="Linear"
      connector="linear"
      description={linearDescription()}
      accounts={null}
      bots={[]}
      notice={
        <div className="space-y-2" role="status">
          <p className="text-[13px] text-secondary">{text}</p>
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            {t('Retry')}
          </Button>
        </div>
      }
    />
  )
}

/** The page before the list arrives: the header and the shape of one account card. */
export function LinearLoading() {
  return (
    <div role="status" className="space-y-5 px-6 pb-8 pt-2">
      <span className="sr-only">{t('Loading…')}</span>
      <div className="flex items-start gap-3">
        <div className="h-10 w-10 flex-none animate-pulse rounded-lg border border-line-control/55 bg-surface-sunken" />
        <div className="min-w-0 flex-1 space-y-2 pt-1">
          <div className="h-4 w-24 animate-pulse rounded bg-surface-sunken" />
          <div className="h-3 w-80 max-w-full animate-pulse rounded bg-surface-muted" />
        </div>
      </div>
      <div className="space-y-3">
        <div className="h-3.5 w-32 animate-pulse rounded bg-surface-sunken" />
        <div className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="h-7 w-7 flex-none animate-pulse rounded-lg bg-surface-sunken" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="h-3.5 w-36 animate-pulse rounded bg-surface-sunken" />
              <div className="h-3 w-56 max-w-full animate-pulse rounded bg-surface-muted" />
            </div>
            <div className="h-8 w-24 flex-none animate-pulse rounded-[10px] bg-surface-sunken" />
          </div>
          <div className="space-y-2 border-t border-line-control/45 pt-3">
            <div className="h-3 w-32 animate-pulse rounded bg-surface-muted" />
            <div className="h-3 w-64 max-w-full animate-pulse rounded bg-surface-muted" />
          </div>
        </div>
      </div>
    </div>
  )
}
