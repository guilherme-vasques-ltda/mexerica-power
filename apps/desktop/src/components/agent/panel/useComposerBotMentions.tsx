// A channel Bot's chips in the composer (MEP-792): a chip wakes its Bot unless it is set to
// only cite it, from the chip's own menu or Alt+Enter in the @ picker. The send carries each
// chip's mode, and never a citation to a server that would read it as a wake.
import { useEffect, useState } from 'react'

import { t } from '../../../i18n'
import { toast } from '../../ui/toast'

import {
  botChipAt,
  botChipOf,
  botChipsIn,
  botMentionName,
  sentBotMentions,
  setBotMentionMode,
} from './composerBotMentions'
import { ComposerBotMentionMenu } from './ComposerBotMentionMenu'
import { readEditorContent } from './composerSerialize'

import type { ChannelAgent } from '../../../api/agent-types'
import type { BotMentionMode } from '../../../api/mention-types'
import type { MentionOption } from './composerMentionChips'
import type { RefObject } from 'react'

export function useComposerBotMentions(
  editorRef: RefObject<HTMLDivElement | null>,
  onEdited: () => void,
  /** The chat the composer writes in: another one closes the menu. */
  chat: string,
  only: { agents: ChannelAgent[]; botMentionModes?: boolean } | undefined,
) {
  const modes = only?.botMentionModes === true
  const scope = `${chat}:${String(modes)}`
  // The Bot chip whose mode menu is open, in the chat it was opened in.
  const [modeChip, setModeChip] = useState<{ chip: HTMLElement; scope: string } | null>(null)
  const chatAgentIds = only?.agents.map((agent) => agent.sessionId) ?? []
  const isChatBot = (option: MentionOption | undefined) =>
    modes && option?.kind === 'session' && chatAgentIds.includes(option.session.sessionId)

  // A click on a Bot chip, or Enter or Space on one focused, opens its mode menu; nothing else.
  useEffect(() => {
    const editor = editorRef.current

    if (!editor || !modes) return
    const open = (event: Event) => {
      const chip = botChipAt(editor, event.target)

      if (!chip || !editor.isContentEditable) return
      event.preventDefault()
      event.stopPropagation()
      setModeChip({ chip, scope })
    }
    const onKey = (event: KeyboardEvent) => {
      if ((event.key === 'Enter' || event.key === ' ') && !event.isComposing) open(event)
    }

    editor.addEventListener('click', open)
    editor.addEventListener('keydown', onKey)

    return () => {
      editor.removeEventListener('click', open)
      editor.removeEventListener('keydown', onKey)
    }
  }, [editorRef, modes, scope])
  // Another chat, or a chip that went away, closes the menu.
  const openChip = modeChip?.scope === scope && modeChip.chip.isConnected ? modeChip.chip : null

  function pickMode(chip: HTMLElement, mode: BotMentionMode) {
    setModeChip(null)
    const editor = editorRef.current

    if (!editor?.contains(chip)) return
    setBotMentionMode(chip, mode)
    // The words are the same: this saves the draft with the new mode.
    onEdited()
    const caret = document.createRange()

    editor.focus({ preventScroll: true })
    caret.setStartAfter(chip)
    caret.collapse(true)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(caret)
  }

  /**
   * The chat's Bot chips as this send carries them, or null when the draft must stay: a chip
   * of a Bot no longer here (or renamed) would send words that no longer name it, and a server
   * that cannot tell a citation from a wake would wake a Bot the person only cited.
   */
  function toSend(text: string) {
    const editor = editorRef.current
    const content = readEditorContent(editor)

    // A seed sent outright is not the editor's message, nor are the editor's chips its.
    if (content.botMentions.length === 0 || content.text.trim() !== text) return undefined
    const stale = botChipsIn(editor).some((chip) => {
      const bot = botChipOf(chip)
      const agent = only?.agents.find((one) => one.sessionId === bot?.id)

      return !agent || botMentionName(agent) !== bot?.displayName
    })
    const sent = stale ? null : sentBotMentions(content, text)

    if (!sent) {
      toast.error(t('This Bot mention is no longer valid. Select the Bot again.'))

      return null
    }
    if (modes) return sent
    if (sent.some((mention) => mention.mode === 'reference')) {
      toast.error(t('Update the server to send context-only mentions.'))

      return null
    }

    // An older server reads a wake from the `@Name` itself, as it always has.
    return undefined
  }

  const menu = (
    <ComposerBotMentionMenu chip={openChip} onPick={pickMode} onClose={() => setModeChip(null)} />
  )

  return { modes, chatAgentIds, isChatBot, toSend, menu }
}
