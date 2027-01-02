// After a provider sign-in the web client's server sends the browser back to `/?web-signin=` with
// what is left to do. The Desktop's address never carries it.
import { toast } from '../components/ui/toast'
import { t } from '../i18n'

let outcome: string | null | undefined

function read(): string | null {
  if (typeof location === 'undefined') return null
  const url = new URL(location.href)
  const found = url.searchParams.get('web-signin')

  if (found === null) return null
  url.searchParams.delete('web-signin')
  history.replaceState(history.state, '', url)

  return found
}

/** Read once and taken out of the address, so a reload does not repeat it. */
function returned(): string | null {
  outcome ??= read()

  return outcome
}

/** The second step a provider sign-in left to do; the page's server keeps its challenge. */
export const pendingWebMfa = () =>
  returned() === 'mfa' ? { token: 'web-session', method: 'oauth' as const } : null

/** Says why a provider sign-in failed, once, and forgets what came back. */
export function tellWebSignIn() {
  const found = returned()

  outcome = null
  if (found && found !== 'mfa') toast.error(t('Sign-in failed'), failure(found))
}

function failure(found: string): string {
  if (found === 'account_exists')
    return t(
      'An account with this email already exists. Sign in with the code sent to it and connect Google in Settings.',
    )
  if (found === 'disposable_email')
    return t('Temporary email addresses are not accepted. Use another email address.')
  if (found === 'unavailable') return t('Nuphos took too long to answer. Please try again.')

  return t('Sign-in did not complete. Please try again.')
}
