import { createContext, createElement, useContext } from 'react'

import { t } from '../../i18n'

import { SpeakerHint } from './speaker'

import type { ChatSpeaker } from './speaker'

/** Empty in every chat that keeps its answers unsigned. */
export const ChatSpeakerContext = createContext<ChatSpeaker | null>(null)

/** The message box of such a chat: whom it writes to and who answers, its controls under it. */
export function useSpeakerBox() {
  const speaker = useContext(ChatSpeakerContext)

  if (!speaker) return {}

  return {
    placeholder: t('Message {name}|project', { name: speaker.to ?? speaker.name }),
    hint: createElement(SpeakerHint, { speaker }),
    controlsBelow: true,
  }
}
