import { t } from '../../i18n'

export const botPacksText = {
  title: () => t('Connected servers'),
  explain: () =>
    t(
      'Choose how this Bot sees each connected server it can already use. Always: ready every time. On request: listed in one short line and loaded only when needed. Off: hidden from the Bot. This never gives the Bot new access.',
    ),
  search: () => t('Search connected servers'),
  empty: () => t('Nothing to choose yet'),
  noMatch: () => t('No pack matches your search'),
  always: () => t('Always'),
  catalog: () => t('On request'),
  off: () => t('Off'),
  server: () => t('Connected server'),
  readFailed: () => t('Could not load the packs'),
  changeFailed: () => t('Could not change the packs'),
  unknownFailure: () => t('Something went wrong'),
}
