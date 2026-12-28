export const BOTS_SECTION = 'bots.list'

export const BOT_TABS = [
  'general',
  'connections',
  'instructions',
  'skills',
  'automations',
  'tools',
] as const
export type BotTab = (typeof BOT_TABS)[number]
export type BotEditorRoute = { bot: string; tab: BotTab }

const isBotTab = (value: string): value is BotTab => BOT_TABS.some((tab) => tab === value)

/** The Settings key of one Bot's editor, on one of its tabs. */
export const botEditorTarget = (bot: string, tab: BotTab = 'general') =>
  `${BOTS_SECTION}#${tab}/${encodeURIComponent(bot)}`

/** The Bot a key asks for; an unknown tab lands on General. */
export function resolveBotEditor(key: string): BotEditorRoute | undefined {
  const prefix = `${BOTS_SECTION}#`

  if (!key.startsWith(prefix)) return
  const [tab = '', id = ''] = key.slice(prefix.length).split('/')

  if (!id) return
  try {
    return { bot: decodeURIComponent(id), tab: isBotTab(tab) ? tab : 'general' }
  } catch {
    return
  }
}
