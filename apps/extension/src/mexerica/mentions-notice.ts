// Tells once, in the side panel, what mentions on X keep, to who updated from a version whose welcome
// screen did not say it.
import { t } from '../shared/i18n'
import { saveSettings } from '../shared/storage'
import { createSwitchRow } from '../shared/switch-row'

const NOTICED = 'mexerica.xMentionsNoticed'

export async function markMentionsNoticed(): Promise<void> {
  await chrome.storage.local.set({ [NOTICED]: true })
}

/** True once at most, and never for who already turned mentions off. */
export async function mentionsNoticeDue(enabled: boolean): Promise<boolean> {
  if ((await chrome.storage.local.get(NOTICED))[NOTICED]) return false
  await markMentionsNoticed()

  return enabled
}

export function createMentionsNotice(enabled: boolean, onClose: () => void): HTMLElement {
  const notice = document.createElement('section')

  notice.className = 'action-card mentions-notice'
  notice.setAttribute('aria-label', t('xMentionsTitle'))
  const { row, input } = createSwitchRow(t('xMentionsTitle'), t('onboardingXMentionsDesc'), enabled)

  input.addEventListener('change', () => void saveSettings({ xMentionsEnabled: input.checked }))
  const buttons = document.createElement('div')

  buttons.className = 'action-card-btns'
  const close = document.createElement('button')

  close.type = 'button'
  close.className = 'mx-btn mx-btn-secondary mx-btn-sm'
  close.textContent = t('noticeClose')
  close.addEventListener('click', onClose)
  buttons.append(close)
  notice.append(row, buttons)

  return notice
}
