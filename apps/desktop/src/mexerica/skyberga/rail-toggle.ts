// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { RailKey } from './rail-copy.ts'

export type MacGrants = { screen: boolean; accessibility: boolean } | null

/** What stops Skyberga from working once it is on, most blocking first. */
export type RailNotice = 'accessibility' | 'screen' | 'screenStale'

/** Set once Screen Recording has read on, so a later "off" can be told apart from never granted. */
export const SCREEN_SEEN_KEY = 'mexerica.skyberga.screenSeen'

/**
 * Accessibility first, since without it nothing acts. Screen Recording that read on before and
 * now reads off is almost always macOS keeping an old grant after an update: the list still shows
 * Mexerica as on, and only switching it off and on again makes the grant match the new app.
 */
export function railNotice(grants: MacGrants, screenSeenBefore: boolean): RailNotice | null {
  if (!grants) return null
  if (!grants.accessibility) return 'accessibility'
  if (!grants.screen) return screenSeenBefore ? 'screenStale' : 'screen'

  return null
}

export const NOTICE_TEXT: Record<RailNotice, RailKey> = {
  accessibility: 'Mexerica needs Accessibility to act in other apps for you.',
  screen: 'Mexerica needs Screen Recording to see the window it works in.',
  screenStale:
    'After the update, macOS needs you to turn Mexerica off and on again in Screen Recording.',
}

export const NOTICE_PERMISSION: Record<RailNotice, 'accessibility' | 'screen'> = {
  accessibility: 'accessibility',
  screen: 'screen',
  screenStale: 'screen',
}
