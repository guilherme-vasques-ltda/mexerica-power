import { config } from '@/config'
import { credentialSource, getConversation } from '@/lib/agent/db'
import { mexeriquinhaRole } from '@/lib/agent/mexeriquinhas'
import { stripPromptControlChars } from '@/lib/agent/prompt-text'
import { conversationSessionConfig } from '@/lib/claude-code-preview/session-config'

import type { AgentConversation } from '@/lib/agent/db'
import type { SessionConfigOption } from '@/lib/claude-code-preview/session-config-options'

type Flags = { mexericaChatSettings?: boolean }

/** Whether a Bot may read settings and propose changes from the chat. */
export function chatSettingsAvailable(flags: Flags = config.byos): boolean {
  return flags.mexericaChatSettings === true
}

/** Who reads and changes: the person in their own conversation, in one team. */
export type SettingScope = { userId: string; teamId: string; sessionId: string }

/** A setting resolved for one scope: what it is called, its value and the screen route that writes it. */
export type ResolvedSetting = {
  /** What the change is about, e.g. the Bot's name; shown in the card. */
  targetName: string
  /** The value as stored. */
  value: string
  /** The value as a person reads it. */
  display: string
  /** Allowed values for a pick, with their names. */
  choices?: { value: string; name: string }[]
  /** The Bot the change applies to. */
  botId: string
}

export type ScreenRequest = { method: 'PATCH' | 'PUT'; path: string; body: Record<string, unknown> }

export type Editable = {
  id: string
  kind: 'propose'
  label: { en: string; pt: string; es: string }
  /** What the model is told the setting is and which values it takes. */
  about: string
  /** Extra target the model passes, e.g. which model option. */
  key?: { name: 'configId'; about: string }
  /** What the read tool tells the model about it now. */
  read(scope: SettingScope): Promise<Record<string, unknown> | string>
  resolve(scope: SettingScope, key?: string): Promise<ResolvedSetting | string>
  /** The one form of a new value that is checked, shown and written; null when it has none. */
  canonical(next: string): string | null
  /** Why a new value is refused, or null. */
  check(next: string, current: ResolvedSetting): string | null
  /** The same request the app's settings screen sends. */
  request(scope: SettingScope, current: ResolvedSetting, next: string, key?: string): ScreenRequest
  displayOf(next: string, current: ResolvedSetting): string
}

type ScreenOnly = {
  id: string
  kind: 'screen'
  /** Where the person changes it, in English for the model to translate. */
  where: string
}

export type SettingDefinition = Editable | ScreenOnly

export const PROPOSAL_TTL_MS = 10 * 60 * 1000

const clean = (value: string, max = 200) =>
  stripPromptControlChars(value).replace(/\s+/gu, ' ').trim().slice(0, max)

async function ownConversation(scope: SettingScope): Promise<AgentConversation | string> {
  const conversation = await getConversation(scope.sessionId, scope.userId, scope.teamId)

  return conversation && conversation.userId === scope.userId
    ? conversation
    : 'Only the person who owns this conversation can change its settings from the chat.'
}

async function ownBot(scope: SettingScope): Promise<AgentConversation | string> {
  const conversation = await ownConversation(scope)

  if (typeof conversation === 'string') return conversation
  const botId = (await credentialSource(conversation)).sessionId
  const bot =
    botId === conversation.sessionId
      ? conversation
      : await getConversation(botId, scope.userId, scope.teamId)

  return bot ?? 'This conversation has no Bot of yours to change.'
}

const botName: Editable = {
  id: 'bot.name',
  kind: 'propose',
  label: { en: 'Bot name', pt: 'Nome do Bot', es: 'Nombre del Bot' },
  about: "This Bot's name, 1 to 120 characters.",
  async read(scope) {
    const current = await botName.resolve(scope)

    return typeof current === 'string' ? current : { current: current.display }
  },
  async resolve(scope) {
    const bot = await ownBot(scope)

    if (typeof bot === 'string') return bot
    const title = clean(bot.title ?? '', 120)

    return {
      targetName: title || 'Bot',
      value: bot.title ?? '',
      display: title,
      botId: bot.sessionId,
    }
  },
  canonical(next) {
    const name = stripPromptControlChars(next).replace(/\s+/gu, ' ').trim()

    return name && name.length <= 120 ? name : null
  },
  check(next, current) {
    if (next === current.value.trim()) return 'That is already its name.'

    return null
  },
  request(scope, current, next) {
    return {
      method: 'PATCH',
      path: `/agent/conversations/${encodeURIComponent(current.botId)}/title?teamId=${encodeURIComponent(scope.teamId)}`,
      body: { title: next },
    }
  },
  displayOf: (next) => next,
}

const faceName = (id: string) => clean(mexeriquinhaRole(id)?.name ?? id, 100)

const botAvatar: Editable = {
  id: 'bot.avatar',
  kind: 'propose',
  label: { en: 'Bot face', pt: 'Rosto do Bot', es: 'Cara del Bot' },
  about: "This Bot's face, by role id: the same ids listed for create_bot's avatar.",
  async read(scope) {
    const current = await botAvatar.resolve(scope)

    return typeof current === 'string' ? current : { current: current.value }
  },
  async resolve(scope) {
    const bot = await ownBot(scope)

    if (typeof bot === 'string') return bot
    const avatar = bot.avatar ?? ''

    return {
      targetName: clean(bot.title ?? '', 120) || 'Bot',
      value: avatar,
      display: faceName(avatar),
      botId: bot.sessionId,
    }
  },
  canonical: (next) => (mexeriquinhaRole(next.trim()) ? next.trim() : null),
  check: (next, current) => (next === current.value ? 'That is already its face.' : null),
  request(scope, current, next) {
    return {
      method: 'PATCH',
      path: `/agent/conversations/${encodeURIComponent(current.botId)}/avatar?teamId=${encodeURIComponent(scope.teamId)}`,
      body: { avatar: next },
    }
  },
  displayOf: (next) => faceName(next),
}

function pickOf(option: SessionConfigOption, value: string): string {
  return clean(option.options.find((entry) => entry.value === value)?.name ?? value, 100)
}

const modelConfig: Editable = {
  id: 'bot.model_config',
  kind: 'propose',
  label: { en: 'Model settings', pt: 'Configuração do modelo', es: 'Configuración del modelo' },
  about:
    "This conversation's model, effort or fast mode. Read it first: pass `key` with the option's `configId` and `value` with one of its `choices`.",
  key: { name: 'configId', about: 'The model option to change, as `configId` from the read.' },
  async read(scope) {
    const conversation = await ownConversation(scope)

    if (typeof conversation === 'string') return conversation
    const state = await conversationSessionConfig(conversation, undefined, scope.userId)

    return {
      status: state.status,
      options: state.options.map((option) => ({
        configId: option.id,
        name: clean(option.name, 100),
        current: option.currentValue,
        choices: option.options.map((entry) => ({
          value: entry.value,
          name: clean(entry.name, 100),
        })),
      })),
    }
  },
  async resolve(scope, key) {
    const conversation = await ownConversation(scope)

    if (typeof conversation === 'string') return conversation
    if (!key) return "Pass `key` with the option's `configId` from the read."
    const state = await conversationSessionConfig(conversation, undefined, scope.userId)
    const option = state.options.find((entry) => entry.id === key)

    if (!option) return `This conversation has no model option \`${clean(key, 100)}\` now.`

    return {
      targetName: clean(option.name, 100),
      value: option.currentValue,
      display: pickOf(option, option.currentValue),
      choices: option.options.map((entry) => ({
        value: entry.value,
        name: clean(entry.name, 100),
      })),
      botId: conversation.sessionId,
    }
  },
  canonical: (next) => (next.length <= 500 ? next : null),
  check(next, current) {
    if (!current.choices?.some((entry) => entry.value === next))
      return "Pick one of the option's `choices`."
    if (next === current.value) return 'That is already the current value.'

    return null
  },
  request(scope, current, next, key) {
    return {
      method: 'PATCH',
      path: `/agent/conversations/${encodeURIComponent(current.botId)}/model-config?teamId=${encodeURIComponent(scope.teamId)}`,
      body: { configId: key, value: next },
    }
  },
  displayOf: (next, current) =>
    clean(current.choices?.find((entry) => entry.value === next)?.name ?? next, 100),
}

const screen = (id: string, where: string): ScreenOnly => ({ id, kind: 'screen', where })

/** Every setting the chat knows about. Anything not listed is screen-only too. */
export const SETTINGS: readonly SettingDefinition[] = [
  botName,
  botAvatar,
  modelConfig,
  screen('bot.instructions', "Bot details: the Bot's standing instructions"),
  screen(
    'account.security',
    'Settings > Account: email, password, two-factor, passkeys and sessions',
  ),
  screen('account.delete', 'Settings > Account: delete the account'),
  screen('keys', 'Settings: API keys, personal credentials, the vault and voice keys'),
  screen('team.members', 'Settings > Team: members, roles, invitations and allowed email domains'),
  screen('team.ownership', 'Settings > Team: transfer ownership, delete or leave the team'),
  screen('billing', 'Settings > Team: plan, usage and billing'),
  screen(
    'bot.access',
    "The Bot's settings: credentials, integrations, participants, archive and delete",
  ),
  screen('auto_mode', 'Settings: automatic mode (skipping permission prompts)'),
  screen('connections', 'Settings > Mexerica Plugins: connect, disconnect and personal keys'),
  screen('runtimes', 'Settings > Agents: team agents and their keys'),
  screen('automations', 'Automations: create, delete, secrets and test runs'),
]

export function settingById(id: string): SettingDefinition | undefined {
  return SETTINGS.find((setting) => setting.id === id)
}

export function editableById(id: string): Editable | undefined {
  const setting = settingById(id)

  return setting?.kind === 'propose' ? setting : undefined
}

export function labelOf(id: string, locale: string | undefined): string {
  const setting = editableById(id)

  if (!setting) return id
  const lang = (locale ?? '').toLowerCase()

  return lang.startsWith('pt')
    ? setting.label.pt
    : lang.startsWith('es')
      ? setting.label.es
      : setting.label.en
}
