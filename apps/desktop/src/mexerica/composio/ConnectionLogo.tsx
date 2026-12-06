import { CloudLogo } from '../../components/CloudLogo'
import { CatalogLogo } from '../../views/cloud/catalog-logo'

import { GOOGLE_SLUGS, nativeKeyOf } from './catalog-dedupe'
import { ServiceLogo } from './CatalogPicker'
import { catalogSlug } from './contract'
import { useCatalogServices } from './use-catalog'

const FRAME =
  'flex h-9 w-9 flex-none items-center justify-center overflow-hidden rounded-lg border border-line-control/55 bg-surface'

/**
 * The logo the server lists for a catalog service. One cached lookup per service, shared by every
 * row that shows it, so a list of connections asks once per service and not once per row.
 */
function useCatalogLogo(teamId: string, slug: string, enabled = true) {
  const lookup = enabled && catalogSlug(slug)
  const found = useCatalogServices(teamId, slug, undefined, lookup).data?.items.find(
    (service) => service.slug === slug,
  )

  return found?.logoUrl ?? null
}

/**
 * A catalog service's logo, wherever one of its connections is shown: the app's own logo when the
 * service also has a native card, else the catalog's logo, with the coloured initial only when
 * there is no image or it fails to load.
 */
export function ConnectionLogo({
  teamId,
  toolkit,
  name,
  logoUrl,
  size,
}: {
  teamId: string
  toolkit: string
  name: string
  /** The logo already at hand, such as from the catalog listing; looked up when missing. */
  logoUrl?: string | null
  size?: number
}) {
  const native = nativeKeyOf(toolkit)
  const found = useCatalogLogo(teamId, toolkit, !native && !logoUrl)

  if (!native) return <ServiceLogo service={{ name, logoUrl: logoUrl || found }} size={size} />
  const logo = Object.hasOwn(GOOGLE_SLUGS, native) ? (
    <CloudLogo provider={native as keyof typeof GOOGLE_SLUGS} size={size ?? 20} />
  ) : (
    <CatalogLogo
      provider={native as Exclude<typeof native, keyof typeof GOOGLE_SLUGS>}
      size={size ?? 20}
    />
  )

  return size ? logo : <span className={FRAME}>{logo}</span>
}
