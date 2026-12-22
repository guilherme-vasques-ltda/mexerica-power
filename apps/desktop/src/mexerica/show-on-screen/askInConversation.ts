import { saveAudioDraft, saveTranscriptDraft } from '../voice/dictationSessionHelpers'
import { detectSecret } from '../paste-secret/detectSecret'

import type { ComposerSend } from '../../components/agent/panel/composerMentionChips'
import type { AskResult, Destination } from './session'

/**
 * Sends a picture and its question through a composer without touching what is typed there. A
 * refused send, or a question that carries a key, waits in that conversation's draft instead.
 */
export async function askInConversation(
  key: string,
  path: string,
  text: string,
  composer: {
    destination: () => Destination | null
    send: ComposerSend | null
    addToDraft: () => void
  },
): Promise<AskResult> {
  if (composer.destination()?.key !== key) return 'moved'
  if (composer.send && !detectSecret(text)) {
    let posted: Promise<boolean> | undefined
    const accepted = await composer.send(text, [path], undefined, {
      confirm: (result) => {
        posted = result
      },
    })

    if (accepted && !posted) return 'handed'
    if (accepted && (await posted)) return 'sent'
  }
  if (composer.destination()?.key === key) composer.addToDraft()
  else {
    saveAudioDraft(key, path)
    saveTranscriptDraft(key, text)
  }

  return 'draft'
}
