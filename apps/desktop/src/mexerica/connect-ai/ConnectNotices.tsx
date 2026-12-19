import { t } from '../../i18n'

/** Why this computer cannot connect an AI with a key, while it cannot. */
export function KeysOff({ enabled, checking }: { enabled: boolean; checking: boolean }) {
  if (enabled) return null

  return (
    <p role="status" className="text-xs text-secondary">
      {checking
        ? t('Checking connection…')
        : t(
            'This computer can’t connect an AI with a key right now. Ask your server administrator to check that it is turned on for your system.',
          )}
    </p>
  )
}

/** This computer's connections could not be read, and why when it is known. */
export function Unavailable({ failed, linux }: { failed: boolean; linux: boolean }) {
  if (!failed) return null

  return (
    <p role="status" className="text-xs text-secondary">
      {linux
        ? t(
            'On Linux, connecting an AI with a key needs glibc 2.36 or later. Systems using musl are not supported.',
          )
        : t('Unavailable right now')}
    </p>
  )
}
