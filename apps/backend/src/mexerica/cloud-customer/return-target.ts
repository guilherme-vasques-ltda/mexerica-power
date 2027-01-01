import { appLink } from '@/mexerica/app-link'
import { WEB_APP_URL } from '@/mexerica/product-urls'

export type CloudReturnTo = 'web' | 'desktop'

export function cloudReturnTarget(
  value: unknown,
  teamId: string,
): { name: CloudReturnTo; url: string } | null {
  if (value === 'web')
    return {
      name: value,
      url: new URL(`/teams/${encodeURIComponent(teamId)}/mexerica-cloud`, WEB_APP_URL).toString(),
    }
  if (value === 'desktop') return { name: value, url: appLink('open') }

  return null
}
