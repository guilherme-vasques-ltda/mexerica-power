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
