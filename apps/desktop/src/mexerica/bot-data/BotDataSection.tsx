import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { LoadFailed } from '../../views/settings/shared'

import { keepsBotData } from './available'
import { StorageView } from './StorageView'

/** The records the person's Bots keep on this computer: seen and deleted only here (MEP-825). */
export function BotDataSection() {
  const user = useCurrentUser()
  const data = useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-bot-data'] as const,
      queryFn: () => window.api.mexericaBotData({ kind: 'view' }),
      enabled: Boolean(user?.id) && keepsBotData(),
      refetchOnMount: 'always',
    },
    queryClient,
  )

  if (!keepsBotData()) return null

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-[15px] font-semibold text-main">
          {t('Local databases')} · {t('This computer')}
        </h2>
        <p className="max-w-prose text-[13px] text-secondary">
          {t(
            'Numbers your Bots keep for you over time. To start, ask a Bot in a private chat, for example: “Keep track of how many pages I read each day.”',
          )}
        </p>
      </div>
      {data.isPending ? (
        <p className="text-[13px] text-secondary">{t('Loading…')}</p>
      ) : data.isError ? (
        <LoadFailed
          message={t('Could not load this section.')}
          onRetry={() => void data.refetch()}
        />
      ) : data.data.databases.length === 0 ? (
        <p className="text-[13px] text-secondary">{t('No saved records yet')}</p>
      ) : (
        <StorageView
          databases={data.data.databases}
          records={(item) => data.data.records[item.id] ?? []}
          preview={async (item) => {
            const plan = await window.api.mexericaBotData({ kind: 'preview', id: item.id })

            return {
              count: plan.count,
              confirm: async () => {
                await window.api.mexericaBotData({ kind: 'confirm', token: plan.token })
                await data.refetch()
              },
            }
          }}
        />
      )}
    </section>
  )
}
