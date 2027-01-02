import { CloudLogo } from '../../components/CloudLogo'
import { CatalogLogo } from '../../views/cloud/catalog-logo'

import { GOOGLE_SLUGS, nativeLogoOf } from './catalog-dedupe'
import { ServiceLogo } from './CatalogPicker'
import { catalogSlug } from './contract'
import { useCatalogServices } from './use-catalog'

const FRAME =
  'flex h-9 w-9 flex-none items-center justify-center overflow-hidden rounded-lg border border-line-control/55 bg-surface'

/**
 * The logo the server lists for a catalog service. One cached lookup per service, shared by every
 * row that shows it, so a list of connections asks once per service and not once per row.
 */
function LookupLogo({
  teamId,
  toolkit,
  name,
  size,
  lazyImage,
}: {
  teamId: string
  toolkit: string
  name: string
  size?: number
  lazyImage?: boolean
}) {
  const found = useCatalogServices(teamId, toolkit, undefined).data?.items.find(
    (service) => service.slug === toolkit,
  )

  return (
    <ServiceLogo
      service={{ name, logoUrl: found?.logoUrl ?? null }}
      size={size}
      lazyImage={lazyImage}
    />
  )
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
  lazyImage,
}: {
  teamId: string
  toolkit: string
  name: string
  /** The catalog's logo (`null` if it has none), or `undefined` if not yet known. */
  logoUrl?: string | null
  size?: number
  lazyImage?: boolean
}) {
  const native = nativeLogoOf(toolkit)

  if (!native) {
    return logoUrl === undefined && catalogSlug(toolkit) ? (
      <LookupLogo teamId={teamId} toolkit={toolkit} name={name} size={size} lazyImage={lazyImage} />
    ) : (
      <ServiceLogo service={{ name, logoUrl: logoUrl ?? null }} size={size} lazyImage={lazyImage} />
    )
  }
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
