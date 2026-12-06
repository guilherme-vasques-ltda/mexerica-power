import { config } from '@/config'
import { AppError } from '@/lib/errors'

/** The Google services a member connected before the catalog, each moved by its own switch. */
export const GOOGLE_CATALOG_SERVICES = [
  {
    toolkit: 'googledrive',
    provider: 'google-drive',
    flag: 'mexericaComposioCatalogGoogledrive',
  },
  {
    toolkit: 'googlecalendar',
    provider: 'google-calendar',
    flag: 'mexericaComposioCatalogGooglecalendar',
  },
  { toolkit: 'gmail', provider: 'gmail', flag: 'mexericaComposioCatalogGmail' },
] as const

export type GoogleCatalogService = (typeof GOOGLE_CATALOG_SERVICES)[number]

export type GoogleCatalogFlags = {
  mexericaComposioCatalog: boolean
} & Partial<Record<GoogleCatalogService['flag'], boolean>>

/** The Google services whose switch is on; none while the catalog itself is off. */
export const migratedGoogleServices = (flags: GoogleCatalogFlags = config.byos) =>
  flags.mexericaComposioCatalog
    ? GOOGLE_CATALOG_SERVICES.filter((service) => flags[service.flag] === true)
    : []

export const migratedGoogleToolkits = (flags: GoogleCatalogFlags = config.byos): string[] =>
  migratedGoogleServices(flags).map(({ toolkit }) => toolkit)

export type CatalogMigrationFlags = GoogleCatalogFlags & {
  mexericaComposioTeam?: boolean
  mexericaComposioCatalogFigma?: boolean
}

/** Figma moves as a team connection (MEP-99), so its switch needs team connections on too. */
export const figmaCatalogOn = (flags: CatalogMigrationFlags = config.byos) =>
  flags.mexericaComposioCatalog &&
  flags.mexericaComposioTeam === true &&
  flags.mexericaComposioCatalogFigma === true

/** Every older service whose switch is on: the Google ones and Figma. */
export const migratedCatalogToolkits = (flags: CatalogMigrationFlags = config.byos): string[] => [
  ...migratedGoogleToolkits(flags),
  ...(figmaCatalogOn(flags) ? ['figma'] : []),
]

/**
 * What counts toward a member's cap of catalog connections: a moved row whose switch is off is
 * hidden and does not count while hidden. Once its switch is on again it counts again, which
 * can leave a member over the cap; new connections are then refused until under it. A team
 * connection counts toward its team's cap, never toward its administrator's.
 */
export const countedCatalogRows = (migrated: readonly string[] = migratedGoogleToolkits()) => ({
  space: { $ne: 'team' as const },
  $nor: [{ 'migratedFrom.id': { $exists: true }, toolkit: { $nin: [...migrated] } }],
})

const isSwitchedToolkit = (toolkit: string) =>
  toolkit === 'figma' || GOOGLE_CATALOG_SERVICES.some((service) => service.toolkit === toolkit)

/** A Google service or Figma runs on the catalog only while its switch is on; any other is not held here. */
export const googleToolkitOpen = (
  toolkit: string,
  migrated: readonly string[] = migratedCatalogToolkits(),
) => !isSwitchedToolkit(toolkit) || migrated.includes(toolkit)

/**
 * Permanently deleting mail stays refused on the catalog too: a migrated Gmail connection
 * keeps the account its older record named, and that record can still be pointed at another
 * account (MEP-83), so an irreversible delete could reach the wrong mailbox. Trash still works.
 */
const REFUSED_ACTIONS: Record<string, ReadonlySet<string>> = {
  gmail: new Set(['GMAIL_DELETE_MESSAGE', 'GMAIL_DELETE_THREAD', 'GMAIL_BATCH_DELETE_MESSAGES']),
}

export const refusedCatalogAction = (toolkit: string, action: string) =>
  REFUSED_ACTIONS[toolkit]?.has(action) === true

/** The connection, when this action may run on it. */
export function allowedCatalogAction<T extends { toolkit: string }>(connection: T, action: string) {
  if (refusedCatalogAction(connection.toolkit, action)) {
    throw new AppError(
      403,
      'composio_action_not_allowed',
      'Permanently deleting mail is not allowed; move it to the trash instead',
    )
  }

  return connection
}
