import { bool } from './env'

/**
 * Device apps (MEP-194): a bot reads and, with a card, changes the person's own Calendar,
 * Reminders, Notes, Contacts and location on their Mac or iPhone. On unless set to false;
 * the apps ask the server before showing anything, and each app starts closed for every bot.
 */
export type MexericaDeviceAppsSettings = {
  enabled: boolean
}

export function mexericaDeviceAppsConfig(): MexericaDeviceAppsSettings {
  return {
    enabled: bool('MEXERICA_DEVICE_APPS', true),
  }
}
