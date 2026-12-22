import { t } from '../../i18n'

import type { PackKind } from './client'

export const botPacksText = {
  title: () => t('Connections and skills'),
  explain: () =>
    t(
      'Choose how this Bot sees each server, connection and team skill it can already use. Always: ready every time. On request: listed in one short line and loaded only when needed. Off: hidden from the Bot. This never gives the Bot new access.',
    ),
  skillNote: () =>
    t(
      'For a skill, On request and Off only stop offering it to the Bot. They do not block its files.',
    ),
  search: () => t('Search connections and skills'),
  empty: () => t('Nothing to choose yet'),
  noMatch: () => t('No pack matches your search'),
  always: () => t('Always'),
  catalog: () => t('On request'),
  off: () => t('Off'),
  kind: (kind: PackKind) =>
    ({
      mcp: t('Connected server'),
      plugin: t('Mexerica Plugins'),
      connector: t('Connection'),
      skill: t('Team skill'),
    })[kind],
  readFailed: () => t('Could not load the packs'),
  changeFailed: () => t('Could not change the packs'),
  unknownFailure: () => t('Something went wrong'),
}
