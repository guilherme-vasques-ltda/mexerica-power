import { api } from '../../api'
import { t } from '../../i18n/index.ts'

type ComposioIntegration = {
  id: string
  label: string
  handle: string
  email?: string | null
  createdAt?: string
}

function composioLoader(
  name: string,
  externalUrl: string,
  list: (teamId: string) => Promise<ComposioIntegration[]>,
  access = t('Read-only'),
) {
  return async (teamId: string, connectorId: string) => {
    const item = (await list(teamId)).find((i) => i.id === connectorId)

    if (!item) return null

    return {
      name: item.label,
      fields: [
        { label: t('Account'), value: item.handle },
        ...(item.email ? [{ label: t('Email'), value: item.email }] : []),
        { label: t('Access'), value: access },
        ...(item.createdAt
          ? [{ label: t('Connected'), value: new Date(item.createdAt).toLocaleString() }]
          : []),
        { label: t('Connector ID'), value: item.id, mono: true },
      ],
      externalUrl,
      externalLabel: t('Open {name}', { name }),
    }
  }
}

export const composioLoaders = {
  figma: composioLoader('Figma', 'https://www.figma.com', api.atlasListFigmaIntegrations),
  supabase: composioLoader(
    'Supabase',
    'https://www.supabase.com',
    api.atlasListSupabaseIntegrations,
  ),
  vercel: composioLoader('Vercel', 'https://www.vercel.com', api.atlasListVercelIntegrations),
  canva: composioLoader(
    'Canva',
    'https://www.canva.com',
    api.atlasListCanvaIntegrations,
    t('Can change things'),
  ),
}
