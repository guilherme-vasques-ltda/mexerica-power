import { compactAloneNotice, compactCommand, compactConversation } from './compact'

import type { ComposerSend } from '../../components/agent/panel/composerMentionChips'
import type { CompactScope } from './compact'

/** Runs the command, or says why it did not; true when the composer may clear. */
function runCommand(
  scope: CompactScope,
  command: 'alone' | 'mixed',
  options: Parameters<ComposerSend>[3],
): boolean {
  if (command === 'mixed') {
    compactAloneNotice()

    return false
  }
  void compactConversation(scope)
  options?.completeWait?.(true)

  return true
}

/** Around every send of a composer: `/compact` runs here and never reaches the chat. */
export const wrapCompactSend =
  (scope: CompactScope, send: ComposerSend): ComposerSend =>
  (text, filePaths, mentions, options) => {
    const command = compactCommand(text, filePaths.length)

    return command ? runCommand(scope, command, options) : send(text, filePaths, mentions, options)
  }
