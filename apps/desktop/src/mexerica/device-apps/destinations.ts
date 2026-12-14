import { t } from '../../i18n/index.ts'

import { DEFAULT_DESTINATION, isDestinationApp } from './contract.ts'

import type { DeviceAppOffer, DeviceDestination, DeviceDestinationApp } from './contract.ts'

/**
 * What one checkbox changes. The default one goes by the `default` marker, so a new default stays
 * released; unchecking it takes back its own id too, so it is not released any other way.
 */
export function releaseTargets(item: DeviceDestination, on: boolean): string[] {
  if (!item.isDefault) return [item.id]

  return on ? [DEFAULT_DESTINATION] : [DEFAULT_DESTINATION, item.id]
}

/** The offered apps a Bot may write in whose writes go only where the person released. */
export const destinationApps = (offers: readonly DeviceAppOffer[]): DeviceDestinationApp[] =>
  offers.flatMap((offer) => (offer.write && isDestinationApp(offer.app) ? [offer.app] : []))

export function destinationsTitle(app: DeviceDestinationApp) {
  if (app === 'notes') return t('Notes folders where Bots can write')

  return app === 'calendar'
    ? t('Calendars where Bots can write')
    : t('Reminder lists where Bots can write')
}

/**
 * The line under a calendar or list that is not kept on this device alone; none otherwise. A
 * shared Notes folder is never listed nor written to, so a folder gets none.
 */
export function sharedLine(app: DeviceDestinationApp, item: DeviceDestination): string | null {
  if (item.local || app === 'notes') return null

  return app === 'calendar'
    ? t('If this calendar is shared, whoever has access sees what the Bot creates.')
    : t('If this list is shared, whoever has access sees what the Bot creates.')
}

/** The one line for a whole list: set when any calendar or list in it may be shared with others. */
export function sharedNote(app: DeviceDestinationApp, items: readonly DeviceDestination[]) {
  const shared = items.find((item) => !item.local)

  return shared ? sharedLine(app, shared) : null
}
