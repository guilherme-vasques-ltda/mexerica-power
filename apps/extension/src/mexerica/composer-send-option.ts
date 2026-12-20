import { t } from '../shared/i18n'
import { saveSettings } from '../shared/storage'

import { readComposerSendKeyMode } from './composer-send'

export function composerSendKeyRow(
  current: unknown,
  mac: boolean,
  onSaved: () => void,
): HTMLElement {
  const row = document.createElement('div')

  row.className = 'opts-switch-row'
  const copy = document.createElement('div')

  copy.className = 'opts-switch-copy'
  const label = document.createElement('span')

  label.className = 'opts-switch-label'
  label.id = 'opts-composer-newline-label'
  label.textContent = t('composerNewlineLabel')
  const desc = document.createElement('span')

  desc.className = 'opts-switch-desc'
  desc.id = 'opts-composer-newline-desc'
  desc.textContent = t('composerNewlineDesc', { keys: mac ? '⌘ Enter' : 'Ctrl+Enter' })
  copy.append(label, desc)

  const toggle = document.createElement('label')

  toggle.className = 'mx-switch'
  const input = document.createElement('input')

  input.type = 'checkbox'
  input.checked = readComposerSendKeyMode(current) === 'enter-for-newline'
  input.setAttribute('aria-labelledby', label.id)
  input.setAttribute('aria-describedby', desc.id)
  const track = document.createElement('span')

  track.className = 'mx-switch-track'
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
  toggle.append(input, track)
  row.append(copy, toggle)

  return row
}
