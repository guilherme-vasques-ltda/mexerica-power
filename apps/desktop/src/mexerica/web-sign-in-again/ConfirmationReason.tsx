import { t } from '../../i18n'
import { Note } from '../../views/settings/ApiKeyEntry'

/** Why connecting an AI waits, in the window that connects it. */
export function ConfirmationReason() {
  return (
    <Note>
      {t(
        'This computer has already had an AI connected. To connect or switch one from the browser, confirm it’s you first.',
      )}
    </Note>
  )
}
