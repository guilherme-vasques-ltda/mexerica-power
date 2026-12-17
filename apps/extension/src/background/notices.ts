// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MEXERICA_BRAND } from '../shared/brand'

export type BadgeMode = 'idle' | 'connected' | 'working' | 'attention'

export async function setToolbarBadge(mode: BadgeMode, tabId?: number): Promise<void> {
  const map: Record<BadgeMode, { text: string; color: string }> = {
    idle: { text: '', color: MEXERICA_BRAND.orange },
    connected: { text: 'ON', color: MEXERICA_BRAND.leaf },
    working: { text: '•••', color: MEXERICA_BRAND.orange },
    attention: { text: '!', color: '#D9383A' },
  }
  const spec = map[mode]

  await chrome.action.setBadgeText({ text: spec.text, ...(tabId ? { tabId } : {}) }).catch(() => {})
  await chrome.action
    .setBadgeBackgroundColor({ color: spec.color, ...(tabId ? { tabId } : {}) })
    .catch(() => {})
}

export async function maybeNotifyUser(
  enabled: boolean,
  id: string,
  title: string,
  message: string,
): Promise<void> {
  if (!enabled) return
  try {
    const granted = await chrome.permissions.contains({ permissions: ['notifications'] })

    if (!granted) return
    await chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
      title,
      message: message.slice(0, 220),
      priority: 2,
    })
  } catch {
    // Notifications permission not granted.
  }
}

export async function clearNotice(id: string): Promise<void> {
  await chrome.notifications.clear(id).catch(() => {})
}
