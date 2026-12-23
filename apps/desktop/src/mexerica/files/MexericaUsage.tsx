import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'

import { StorageUsageBar } from './StorageUsageBar'
import { useStorageQuotaQuery } from './use-bot-files'

/** The person's files on the server, apart from what stays on their computer. */
export function MexericaUsage() {
  const quota = useStorageQuotaQuery(true)

  return (
    <section className="space-y-2 rounded-lg bg-surface-raised p-4">
      <h2 className="text-[15px] font-semibold text-main">{t('Space in Mexerica storage')}</h2>
      {quota.isPending ? (
        <p className="text-[13px] text-secondary">{t('Loading…')}</p>
      ) : quota.isError || !quota.data ? (
        <LoadFailed
          message={t('Could not measure your storage use.')}
          onRetry={() => void quota.refetch()}
        />
      ) : (
        <StorageUsageBar quota={quota.data} usage={undefined} account />
      )}
      <p className="text-[13px] text-secondary">
        {t('Files in your own storage do not count here.')}
      </p>
    </section>
  )
}
