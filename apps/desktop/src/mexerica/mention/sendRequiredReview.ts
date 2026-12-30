import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { bergaCapabilities } from '../berga/client'

/** An unsupported send leaves the required model and the draft intact. */
export async function sendRequiredReview(
  teamId: string,
  stillInChat: () => boolean,
  send: () => boolean | Promise<boolean>,
) {
  const caps = await bergaCapabilities(teamId).catch(() => null)

  if (caps?.requiredReviewer && stillInChat()) return send()

  toast.error(t('Could not send the message'), t('Required reviewers are unavailable here.'))

  return false
}
