// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'
import { t } from '../../i18n/index.ts'
import { PLUGINS_BRAND_NAME } from '../../mexerica/brand.ts'

export async function loadTrelloInfo(teamId: string, connectorId: string) {
  const item = (await api.atlasListTrelloIntegrations(teamId)).find((i) => i.id === connectorId)

  if (!item) return null

  return {
    name: item.label,
    fields: [
      { label: t('Account'), value: item.username },
      { label: t('Authorization'), value: `${PLUGINS_BRAND_NAME} (OAuth 1.0)` },
    ],
    externalUrl: 'https://trello.com',
    externalLabel: t('Open {name}', { name: 'Trello' }),
  }
}
