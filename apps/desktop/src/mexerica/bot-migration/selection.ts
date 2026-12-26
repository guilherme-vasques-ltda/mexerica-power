// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type {
  MigrationBot,
  MigrationChat,
  MigrationManifest,
  MigrationPick,
} from '../../../shared/mexerica/bot-migration'
import type { BotImportPreview } from '../../api/bot-import-types'

export type Choice = MigrationPick['bots'][number] & { included: boolean }
export type Choices = { bots: Choice[]; chats: Choice[] }
export const limits = {
  bots: 100,
  chats: 100,
  memories: 100,
  skills: 64,
  files: 5000,
  schedules: 64,
}

// Never silently take the first N from a larger list. Let the person choose which ones.
function defaults<T>(values: T[], limit: number) {
  return values.length <= limit ? values : []
}

function initialChoice(setup: MigrationBot | MigrationChat, included: boolean): Choice {
  const bot = 'files' in setup ? setup : undefined

  return {
    key: setup.key,
    included,
    memories: defaults(bot?.memories.map((_, index) => index) ?? [], limits.memories),
    skills: defaults(bot?.skills.map((skill) => skill.key) ?? [], limits.skills),
    files: defaults(bot?.files.map((file) => file.path) ?? [], limits.files),
    schedules: defaults(
      setup.schedules.map((routine) => routine.key),
      limits.schedules,
    ),
  }
}

export function initialChoices({ bots, chats }: MigrationManifest): Choices {
  const includeBots = bots.length <= limits.bots

  return {
    bots: bots.map((bot) => initialChoice(bot, includeBots)),
    chats: chats.map((chat) => initialChoice(chat, includeBots && chats.length <= limits.chats)),
  }
}

export function incomplete(chat: Pick<MigrationChat, 'members' | 'lead'>, members: Set<string>) {
  return (
    !chat.members.length ||
    chat.members.some((key) => !members.has(key)) ||
    Boolean(chat.lead && !chat.members.includes(chat.lead))
  )
}

function missingFiles(bot: MigrationBot, choice: Choice) {
  if (!choice.included) return []
  const prompts = bot.schedules
    .filter((routine) => choice.schedules.includes(routine.key))
    .map((routine) => routine.prompt)
  const text = [bot.instructions, ...prompts].join('\n')

  if (!text.includes('{{file:')) return []
  const paths = new Set(choice.files)
  const destinations = new Set(
    bot.files.filter((file) => paths.has(file.path)).map((file) => file.destination),
  )

  return [...new Set([...text.matchAll(/\{\{file:([^}]+)\}\}/gu)].map((match) => match[1]))].filter(
    (destination) => !destinations.has(destination),
  )
}

export function selection(manifest: MigrationManifest, choices: Choices) {
  const pick: MigrationPick = {
    bots: choices.bots
      .filter((bot) => bot.included)
      .map(({ key, memories, skills, files, schedules }) => ({
        key,
        memories,
        skills,
        files,
        schedules,
      })),
    chats: choices.chats
      .filter((chat) => chat.included)
      .map(({ key, schedules }) => ({ key, schedules })),
  }
  const members = new Set(pick.bots.map((bot) => bot.key))
  const blocked = manifest.chats.map((chat) => incomplete(chat, members))
  const missing = manifest.bots.map((bot, index) => missingFiles(bot, choices.bots[index]))
  const needsMembers = blocked.some((value, index) => value && choices.chats[index].included)
  const needsFiles = missing.some((files) => files.length > 0)

  return { pick, blocked, missing, needsMembers, needsFiles }
}

export function serverSelection(preview: BotImportPreview) {
  const { bots, chats } = preview.manifest
  const botKeys = preview.selection?.botKeys ?? bots.map((bot) => bot.key)
  const chatKeys = preview.selection?.chatKeys ?? chats.map((chat) => chat.key)
  const members = new Set(bots.filter((bot) => botKeys.includes(bot.key)).map((bot) => bot.key))
  const groups = chats.filter((chat) => chatKeys.includes(chat.key))
  const blocked = !members.size || groups.some((chat) => incomplete(chat, members))
  const items = preview.items.filter((item) =>
    (item.kind === 'bot' ? botKeys : chatKeys).includes(item.key),
  )

  return {
    items,
    blocked,
    complete: items.length > 0 && items.every((item) => item.state === 'applied'),
    apply: { botKeys, chatKeys, enableSchedules: false, scheduleActivationConfirmed: false },
  }
}
