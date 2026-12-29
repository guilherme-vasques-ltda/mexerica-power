import { t } from '../../i18n'

export const withdrawnText = (version: string) =>
  t(
    'Version {version} is no longer offered, but it is already prepared and will install when you quit Nuphos. The right version will be offered here when it is out.',
    { version },
  )
