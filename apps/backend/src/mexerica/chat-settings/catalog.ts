import { conversationSessionConfig } from '@/lib/claude-code-preview/session-config'

import { clean, ownConversation } from './catalog-base'
import { botAvatar, botInstructionsSetting, botName } from './catalog-bot'
import { automationEnabled, teamInstruction, teamName } from './catalog-team'
import { say } from './words'

import type { Editable, ScreenOnly, SettingDefinition } from './catalog-base'
import type { SessionConfigOption } from '@/lib/claude-code-preview/session-config-options'

export { chatSettingsAvailable, PROPOSAL_TTL_MS } from './catalog-base'
export type {
  Editable,
  ResolvedSetting,
  ScreenRequest,
  SettingDefinition,
  SettingScope,
} from './catalog-base'

function pickOf(option: SessionConfigOption, value: string): string {
  return clean(option.options.find((entry) => entry.value === value)?.name ?? value, 100)
}

const modelConfig: Editable = {
  id: 'bot.model_config',
  kind: 'propose',
  label: {
    en: 'Model settings',
    pt: 'Configuração do modelo',
    es: 'Configuración del modelo',
    fr: 'Réglages du modèle',
    id: 'Pengaturan model',
    ja: 'モデル設定',
    ko: '모델 설정',
    th: 'การตั้งค่าโมเดล',
    zhCN: '模型设置',
    zhTW: '模型設定',
  },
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
  botInstructionsSetting,
  teamName,
  teamInstruction,
  automationEnabled,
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
  screen(
    'device.appearance',
    'Desktop Settings > Appearance: time format, technical activity and tips while waiting. For the names in the language of the person read mexerica_docs, client-surfaces, “Find an Appearance setting on Desktop”. Device state is unknown.',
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

  return say(setting.label, locale)
}
