import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { windowApi } from './contract.ts'
import { consentCopy, prepareIssueText } from './copy.ts'
import { takeChannelVideo } from './handoff.ts'

import type { ChannelVideoPost } from '../../../shared/mexerica/video-attachments.ts'

export async function postChannelVideo(
  paths: readonly string[],
  post: Omit<ChannelVideoPost, 'instanceId' | 'model' | 'receipt' | 'botId'>,
) {
  const send = windowApi()?.mexericaPostChannelVideo
  const approved = takeChannelVideo(post.chatId, paths)

  if (!send || !approved) {
    refuseVideo()

    return false
  }
  try {
    const outcome = await send({ ...post, ...approved })

    if (outcome.ok) return true
    toast.error(consentCopy().failed, prepareIssueText(outcome.issue))
  } catch (error) {
    toast.apiError(t('Could not send the message'), error, {
      fallback: t('Check your connection and try again.'),
    })
  }

  return false
}

export function refuseVideo() {
  toast.error(
    t('Video attachments are not available here.'),
    t('Remove the video to send your message.'),
  )

  return false
}
