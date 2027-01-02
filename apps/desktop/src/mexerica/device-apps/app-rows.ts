// The apps the Device apps screen lists for one computer. Two things stay apart on each row: what
// the system allows Mexerica, and which Bots the person allowed. A Bot can use the app only with both.
import { t } from '../../i18n/index.ts'

import { accessLabel, appLabel, nameList } from './model.ts'
import { offeredFor } from './picker.ts'

import type {
  DeviceAppAccess,
  DeviceAppId,
  DeviceAppOffer,
  DeviceAppSystemStatus,
  DeviceStatus,
  LocalDeviceApps,
} from './contract.ts'
import type { MacBlock } from './model.ts'
import type { PickerBot } from './picker.ts'

export type AppRow = {
  app: DeviceAppId
  label: string
  /** The Bots with access saved here and what each may do. */
  holders: { bot: PickerBot; access: DeviceAppAccess }[]
  /** What the person may choose now: only `none` while the computer does not say it has the app. */
  levels: DeviceAppAccess[]
  /** Set while macOS keeps the app from Mexerica: why, and the one next step if there is one. */
  block: MacBlock | null
}

/** This computer's answer in the same words another Mac uses. */
export function localStatus(local: LocalDeviceApps): DeviceStatus {
  if (!local) return { state: 'unknown' }

  return 'apps' in local ? { state: 'ready', apps: local.apps } : { state: 'unsupported' }
}

/** Whether the computer left an offered app without an answer, which is not the same as none. */
export const isUnverified = (offers: readonly DeviceAppOffer[], status: DeviceStatus) =>
  status.state === 'unknown' ||
  (status.state === 'ready' && offers.some(({ app }) => status.apps[app] === undefined))

/**
 * The apps to show for one computer: those it says it has, and any other a Bot still has access
 * to there, which can only be taken away until the computer answers.
 */
export function appRows(
  offers: readonly DeviceAppOffer[],
  status: DeviceStatus,
  bots: readonly PickerBot[],
  access: (botId: string, app: DeviceAppId) => DeviceAppAccess,
  blockFor: (app: DeviceAppId, system: DeviceAppSystemStatus) => MacBlock | null,
): AppRow[] {
  return offers.flatMap(({ app, write }): AppRow[] => {
    const levels: DeviceAppAccess[] = write ? ['none', 'read', 'readWrite'] : ['none', 'read']
    const holders = bots
      .filter(offeredFor(app))
      .map((bot) => {
        const saved = access(bot.sessionId, app)

        return { bot, access: levels.includes(saved) ? saved : 'read' }
      })
      .filter((holder) => holder.access !== 'none')
    const system = status.state === 'ready' ? status.apps[app] : undefined
    const row = { app, label: appLabel(app), holders }

    if (system && system !== 'unsupported')
      return [{ ...row, levels, block: blockFor(app, system) }]

    return holders.length > 0 ? [{ ...row, levels: ['none'], block: null }] : []
  })
}

export const botTitle = (bot: PickerBot) => bot.title || t('Bot|deviceApps')

/** Who has access to one app, by what each may do: "View and create: Ana · Only view: Bia". */
export function holdersText(holders: AppRow['holders']): string {
  if (holders.length === 0) return t('No Bot has access.')

  return (['readWrite', 'read'] as const)
    .map((level) => ({
      level,
      names: holders.filter(({ access }) => access === level).map(({ bot }) => botTitle(bot)),
    }))
    .filter(({ names }) => names.length > 0)
    .map(({ level, names }) => `${accessLabel(level)}: ${nameList(names)}`)
    .join(' · ')
}
