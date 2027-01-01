import { t } from '../../i18n/index.ts'

/** What a refused change says, by the server's code only. */
export function imageProblem(code: string | undefined): string {
  const said: Record<string, string> = {
    image_key_invalid: t('The service did not accept this key.'),
    image_key_malformed: t('This does not look like an API key.'),
    image_key_missing: t('Save a working fal.ai key in Settings > Image creation first.'),
    image_key_checks_limited: t('Too many key checks. Try again later.'),
    image_unreachable: t('Could not reach the service. Try again.'),
    image_not_allowed: t('This Bot may no longer create images. Let it in and try again.'),
    image_daily_limit: t('This Bot reached its limit of images for today. Try again tomorrow.'),
    image_no_space: t('There is no room for the image in the Bot’s files.'),
    image_order_changed: t('This request changed. Ask the Bot for a new one.'),
    image_order_expired: t('This card expired'),
    fal_not_allowed: t('This Agent may no longer use your fal.ai key.'),
    fal_key_missing: t('Save a working fal.ai key in Settings > Image creation first.'),
    fal_daily_limit: t('This Agent reached its fal.ai requests for today. Try again tomorrow.'),
    fal_batch_changed: t('This batch changed. Look at it again.'),
    fal_batch_expired: t('This card expired'),
    voice_insecure_server: t('Image creation needs a server with HTTPS, to keep your key private.'),
  }

  return said[code ?? ''] ?? t('Something went wrong')
}
