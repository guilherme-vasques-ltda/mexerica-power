import { t } from '../../i18n/index.ts'

/** What a refused change says, by the server's code only. */
export function outsideCheckProblem(code: string | undefined): string {
  const said: Record<string, string> = {
    outside_check_needs_key: t('Save a working Google key first.'),
    voice_key_invalid: t('The provider did not accept this key.'),
    voice_key_malformed: t('This does not look like an API key.'),
    voice_key_checks_limited: t('Too many key checks. Try again later.'),
    voice_provider_limited: t(
      'The provider is limiting requests. Wait a few minutes and try again.',
    ),
    voice_provider_unreachable: t('Could not reach the service. Try again.'),
    voice_insecure_server: t('This check needs a server with HTTPS, to keep your keys private.'),
  }

  return said[code ?? ''] ?? t('Something went wrong')
}
