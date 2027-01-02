import { t } from '../../i18n'

const INSTALL_FAILED = /^Couldn['’]t install .+? on this runtime['’]s computer: ([\s\S]+)$/u
const NOT_INSTALLED = /^.+? isn['’]t installed on this runtime['’]s computer\./u
/** The server's fixed words when a Pi sign-in fails, whatever the computer's reason was. */
const PI_FAILED =
  'Sign-in did not complete. Start again and finish the sign-in, or check the API key if you entered one.'

/**
 * What the computer said when it could not install the agent's CLI. The server reports it as
 * the sign-in's failure, in English; the setup steps show it on the install step instead.
 */
export function installFailureReason(error: string | null | undefined): string | undefined {
  return error?.match(INSTALL_FAILED)?.[1]?.trim()
}

/** The server's setup failures, in the app's language; anything else as it came. */
export function setupErrorText(error: string | null | undefined, name: string) {
  if (!error) return undefined
  if (error === PI_FAILED)
    return t(
      'Sign-in did not complete. Start again and finish the sign-in, or check the API key if you entered one.',
    )
  if (NOT_INSTALLED.test(error))
    return t(
      '{name} isn’t installed on this computer. Update Nuphos there so it can install {name}, then try again.',
      { name },
    )

  return error
}
