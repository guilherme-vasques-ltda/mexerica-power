import { t } from '../shared/i18n'
import { saveSettings } from '../shared/storage'
import { createSwitchRow } from '../shared/switch-row'

import { readComposerSendKeyMode } from './composer-send'

export function composerSendKeyRow(
  current: unknown,
  mac: boolean,
  onSaved: () => void,
): HTMLElement {
  const { row, label, desc, input } = createSwitchRow(
    t('composerNewlineLabel'),
    t('composerNewlineDesc', { keys: mac ? '⌘ Enter' : 'Ctrl+Enter' }),
    readComposerSendKeyMode(current) === 'enter-for-newline',
  )

  label.id = 'opts-composer-newline-label'
  desc.id = 'opts-composer-newline-desc'
  input.setAttribute('aria-labelledby', label.id)
  input.setAttribute('aria-describedby', desc.id)
  input.addEventListener('change', async () => {
    const newline = input.checked

    try {
      await saveSettings({ composerSendKeyMode: newline ? 'enter-for-newline' : 'enter-to-send' })
    } catch {
      input.checked = !newline

      return
    }
    onSaved()
  })

  return row
}
