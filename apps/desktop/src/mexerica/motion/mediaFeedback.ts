import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { MediaProblem } from './media/problem'
import { isClip, isPhoto } from './production'

import type { Production } from './production'

export function mediaFeedback(err: unknown, plan: Production, id?: string) {
  const issue = err instanceof MediaProblem ? err : undefined
  const asset = plan.ativos.find((a) => a.id === (issue?.asset ?? id))
  const title = t('Could not open this media')
  const names: Record<string, string> = {
    voz: t('Voice'),
    musica: t('Music'),
    efeito: t('Sound effects'),
  }
  const label = asset && plan.estilo === 'lancamento' ? names[asset.id] : asset?.id
  let fallback = t('Choose another file')

  if (issue?.reason === 'short') fallback = t('This clip is too short. Choose a longer file.')
  else if (issue?.reason === 'size') fallback = t('This file is too large to read.')
  else if (asset) {
    let formats = 'WAV / MP3'

    if (isPhoto(asset)) formats = 'JPG / PNG'
    else if (isClip(asset)) formats = 'MP4 (H.264) / WebM'

    fallback += ` · ${formats}`
  }
  toast.apiError(label ? `${title} · ${label}` : title, err, { fallback })
}
