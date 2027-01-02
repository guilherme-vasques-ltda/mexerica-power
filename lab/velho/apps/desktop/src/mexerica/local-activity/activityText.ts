import { t } from '../../i18n/index.ts'

import type { DeviceExecAuditEntry, DeviceExecOrigin } from '../../api/device-types.ts'

/** What a recorded action touched on the computer, for its icon. */
export type ActivityKind = 'browser' | 'computer' | 'vault' | 'files' | 'terminal'

export type ActivityTone = 'success' | 'warning' | 'error' | 'neutral'

type Phrase = { done: (who: string) => string; asked: (who: string) => string }

type Action = { kind: ActivityKind; phrase: Phrase }

const action = (kind: ActivityKind, phrase: Phrase): Action => ({ kind, phrase })

const OPEN_SITE = (site: string): Phrase => ({
  done: (who) => t('{who} opened a website in the browser ({site})', { who, site }),
  asked: (who) => t('{who} asked to open a website in the browser ({site})', { who, site }),
})

const PHRASES = {
  openPage: {
    done: (who) => t('{who} opened a website in the browser', { who }),
    asked: (who) => t('{who} asked to open a website in the browser', { who }),
  },
  lookPage: {
    done: (who) => t('{who} looked at a page in the browser', { who }),
    asked: (who) => t('{who} asked to look at a page in the browser', { who }),
  },
  fillForm: {
    done: (who) => t('{who} filled in a form in the browser', { who }),
    asked: (who) => t('{who} asked to fill in a form in the browser', { who }),
  },
  useBrowser: {
    done: (who) => t('{who} used the browser', { who }),
    asked: (who) => t('{who} asked to use the browser', { who }),
  },
  seeApps: {
    done: (who) => t('{who} looked at the open apps', { who }),
    asked: (who) => t('{who} asked to see the open apps', { who }),
  },
  seeScreen: {
    done: (who) => t('{who} looked at the screen', { who }),
    asked: (who) => t('{who} asked to look at the screen', { who }),
  },
  clickType: {
    done: (who) => t('{who} clicked or typed on the computer', { who }),
    asked: (who) => t('{who} asked to click or type on the computer', { who }),
  },
  openApp: {
    done: (who) => t('{who} opened an app on the computer', { who }),
    asked: (who) => t('{who} asked to open an app on the computer', { who }),
  },
  guide: {
    done: (who) => t('{who} checked how to use the computer', { who }),
    asked: (who) => t('{who} asked to check how to use the computer', { who }),
  },
  control: {
    done: (who) => t('{who} controlled the computer', { who }),
    asked: (who) => t('{who} asked to control the computer', { who }),
  },
  vaultList: {
    done: (who) => t('{who} checked the Vault list', { who }),
    asked: (who) => t('{who} asked to check the Vault list', { who }),
  },
  vaultItem: {
    done: (who) => t('{who} used an item from the Vault', { who }),
    asked: (who) => t('{who} asked to use an item from the Vault', { who }),
  },
  fileOut: {
    done: (who) => t('{who} copied a file from this computer', { who }),
    asked: (who) => t('{who} asked to copy a file from this computer', { who }),
  },
  fileIn: {
    done: (who) => t('{who} saved a file on this computer', { who }),
    asked: (who) => t('{who} asked to save a file on this computer', { who }),
  },
  command: {
    done: (who) => t('{who} ran a command in the terminal', { who }),
    asked: (who) => t('{who} asked to run a command in the terminal', { who }),
  },
} satisfies Record<string, Phrase>

const SEE_SCREEN = new Set(['screenshot', 'capture', 'get_state', 'get_window_state', 'read'])
const CLICK_TYPE = new Set(['click', 'type_text', 'press_key', 'scroll', 'drag'])

/** The site of a web address, without "www.", or null when the text is not one. */
function siteOf(text: string | undefined): string | null {
  if (!text || !/^https?:\/\//i.test(text)) return null
  try {
    return new URL(text).hostname.replace(/^www\./i, '') || null
  } catch {
    return null
  }
}

function browserAction(words: string[]): Action {
  const [verb, ...rest] = words

  if (verb === 'phone') return action('browser', PHRASES.lookPage)
  if (verb === 'open' || verb === 'navigate') {
    const site = siteOf(rest.find((word) => !word.startsWith('tab=')))

    return action('browser', site ? OPEN_SITE(site) : PHRASES.openPage)
  }
  if (verb === 'tabs' || verb === 'screenshot' || verb === 'show')
    return action('browser', PHRASES.lookPage)
  if (verb === 'fill') return action('browser', PHRASES.fillForm)

  return action('browser', PHRASES.useBrowser)
}

function computerAction(words: string[]): Action {
  const first = words[0] ?? ''
  const tool = first.startsWith('tool=') ? first.slice(5) : first
  const category = words.find((word) => word.startsWith('category='))?.slice(9)

  if (tool === 'get_guide') return action('computer', PHRASES.guide)
  if (tool === 'list_apps' || tool === 'list_windows') return action('computer', PHRASES.seeApps)
  if (tool === 'launch_app' || category === 'app') return action('computer', PHRASES.openApp)
  if (CLICK_TYPE.has(tool) || category === 'input') return action('computer', PHRASES.clickType)
  if (SEE_SCREEN.has(tool) || category === 'observation')
    return action('computer', PHRASES.seeScreen)

  return action('computer', PHRASES.control)
}

/** Reads the kind of action out of the recorded command; whatever is not a known tool ran in a terminal. */
export function activityAction(command: string): Action {
  const [head = '', ...words] = command.trim().split(/\s+/)

  if (head === '[browser]') return browserAction(words)
  if (head === 'local_browser') return action('browser', PHRASES.useBrowser)
  if (head === '[computer-use]') return computerAction(words)
  if (head === 'local_cua') return action('computer', PHRASES.control)
  if (head === 'vault_list') return action('vault', PHRASES.vaultList)
  if (head === 'vault_get') return action('vault', PHRASES.vaultItem)
  if (head === 'local_upload') return action('files', PHRASES.fileOut)
  if (head === 'local_download') return action('files', PHRASES.fileIn)

  return action('terminal', PHRASES.command)
}

/** Who did it: the Bot by name when this app knows the conversation's Bot. */
export function actorName(botName: string | null | undefined): string {
  const name = botName?.trim()

  return name ? t('The Bot {name}', { name }) : t('A Bot')
}

/** One sentence for one recorded action, in the past when it ran and as a request when it did not. */
export function activitySentence(
  entry: Pick<DeviceExecAuditEntry, 'command' | 'outcome'>,
  botName?: string | null,
): { kind: ActivityKind; text: string } {
  const { kind, phrase } = activityAction(entry.command)
  const who = actorName(botName)

  return { kind, text: entry.outcome === 'ok' ? phrase.done(who) : phrase.asked(who) }
}

const NOT_DONE_REASONS: Partial<Record<string, () => string>> = {
  device_unavailable: () => t('Not done: the computer was not available'),
  box_vcpu_limit: () => t('Not done: the computer was not available'),
  not_team_member: () => t('Not done: no longer in the team'),
  unsupported: () => t('Not done: the app needs an update'),
}

function notDone(reason: string | null, otherwise: () => string): string {
  return (reason ? NOT_DONE_REASONS[reason]?.() : undefined) ?? otherwise()
}

/** The result in plain words. */
export function activityStatus(
  entry: Pick<DeviceExecAuditEntry, 'outcome' | 'exitCode' | 'reason'>,
): { label: string; tone: ActivityTone } {
  switch (entry.outcome) {
    case 'ok':
      return !entry.exitCode && !entry.reason
        ? { label: t('Done|activity'), tone: 'success' }
        : { label: t('Finished with an error'), tone: 'warning' }
    case 'timeout':
      return { label: t('Not done: it took too long'), tone: 'error' }
    case 'device_offline':
      return { label: t('Not done: the computer was offline'), tone: 'error' }
    case 'rejected':
      return {
        label: notDone(entry.reason, () => t('Not done: no permission')),
        tone: 'neutral',
      }
    case 'error':
      return {
        label: notDone(entry.reason, () => t('Not done: something failed')),
        tone: 'error',
      }
    case 'unknown':
      return { label: t('No details'), tone: 'neutral' }
  }
}

/** Who asked the Bot: the person when it was you, otherwise what started it. */
export function requesterLabel(origin: DeviceExecOrigin, askedByYou: boolean): string {
  switch (origin) {
    case 'user':
      return askedByYou ? t('You') : t('Someone on your team')
    case 'trigger':
      return t('An automatic rule')
    case 'automation':
      return t('A scheduled task')
    case 'database-alert':
      return t('A database alert')
  }
}
