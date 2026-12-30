export const UPDATES_SETTINGS_KEY = 'device.updates'
export const OPEN_UPDATES = 'mexerica:open-updates'

export function openUpdates() {
  window.dispatchEvent(new Event(OPEN_UPDATES))
}
