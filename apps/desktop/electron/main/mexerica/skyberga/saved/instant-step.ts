// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An instant command as a step to do again.
import { asksAgain } from '../again.ts'
import { parseInstantCommand } from '../instant.ts'
import { executorKeys, quickScrollInput } from '../quick-input.ts'
import { shortcutFor } from '../quick-runner-types.ts'

import { cleanUrl } from './secrets.ts'

import type { SavedStep } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

export { asksAgain }

/** Null when it is no command, or one that leaves nothing to do again. */
export function instantStep(text: string): SavedStep | null {
  const intent = parseInstantCommand(text)

  if (!intent) return null
  switch (intent.kind) {
    case 'open_app':
      return { action: 'open_app', app: intent.app }
    case 'open_url': {
      const url = cleanUrl(intent.url)

      return url ? { action: 'open_url', url } : null
    }
    case 'scroll': {
      const input = intent.keep ? null : quickScrollInput(intent)

      if (!input) return null

      return input.action === 'keys' ? { action: 'keys', keys: input.keys } : input
    }
    case 'history':
    case 'tab':
    case 'zoom':
      return intent.kind === 'history' && intent.action === 'undo'
        ? null
        : { action: 'keys', keys: executorKeys(shortcutFor(intent, 'darwin')) }
    case 'volume':
      return { action: 'volume', change: intent.action }
    case 'setting':
    case 'find':
    case 'invalid_url':
    case 'click_label':
    case 'clear':
    case 'control':
      return null
  }
}

/** Commands that change nothing a saved request would do. */
export const leavesNothing = (kind: string) =>
  kind === 'control' || kind === 'clear' || kind === 'point'
