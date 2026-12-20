// The providers a client and the Bot are told about, with the actions each one's machines take.
// instabox, listed only where Boxes can be made, keeps its own path; the rest come from the
// registry. A client from before the list ignores it and offers instabox as it always did.
import { INSTABOX_ACTIONS } from './instabox-actions'
import { BOX_DRIVERS } from './registry'

import type { BoxDriverRegistry } from './registry'
import type { BoxProviderSummary } from './types'

export const INSTABOX_PROVIDER: BoxProviderSummary = {
  id: 'instabox',
  actions: INSTABOX_ACTIONS,
  ephemeral: false,
  macos: false,
  desktop: true,
}

export function announcedBoxProviders(
  instabox: boolean,
  drivers: Pick<BoxDriverRegistry, 'boxProviders'> = BOX_DRIVERS,
): BoxProviderSummary[] {
  return [...(instabox ? [INSTABOX_PROVIDER] : []), ...drivers.boxProviders()]
}
