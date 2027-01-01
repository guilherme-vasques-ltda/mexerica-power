import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'

import type { ProjectCatalog } from '../projects/queries'

type Props = { catalog: Pick<ProjectCatalog, 'loading' | 'failed' | 'retry'> }

/** What to say while it is not known which projects there are. */
export function CatalogStatus({ catalog: { loading, failed, retry } }: Props) {
  if (!loading && !failed) return null

  return (
    <div className="text-[13px] text-tertiary">
      {loading ? (
        <p role="status">{t('Loading…')}</p>
      ) : (
        <LoadFailed message={t('Could not load the projects.')} onRetry={retry} />
      )}
    </div>
  )
}
