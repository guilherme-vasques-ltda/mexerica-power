import type {
  MigrationManifest,
  MigrationPick,
  MigrationSchedule,
} from '../../../shared/mexerica/bot-migration.ts'

// Build from the worker's immutable preview. The renderer supplies only keys and indices.
function selected<T, K>(items: T[], keys: K[], by: (item: T, index: number) => K, max: number) {
  const wanted = new Set(keys)
  const found = items.filter((item, i) => wanted.has(by(item, i)))

  if (keys.length > max || wanted.size !== keys.length || found.length !== keys.length)
    throw new Error('Invalid migration selection')

  return found
}

const byKey = ({ key }: { key: string }) => key
const schedules = (routines: MigrationSchedule[], keys: string[]) =>
  selected(routines, keys, byKey, 64).map((routine) => ({ ...routine, requestedEnabled: false }))

export function selectMigration(
  manifest: MigrationManifest,
  pick: MigrationPick,
): MigrationManifest {
  const botKeys = pick.bots.map(byKey)
  const bots = selected(manifest.bots, botKeys, byKey, 100).map((bot) => {
    const choice = pick.bots.find(({ key }) => bot.key === key)!
    const files = selected(bot.files, choice.files, (file) => file.path, 5000)
    const routines = schedules(bot.schedules, choice.schedules)
    const references = new Set(files.map((file) => file.destination))

    for (const text of [bot.instructions, ...routines.map((r) => r.prompt)]) {
      for (const match of text.matchAll(/\{\{file:([^}]+)\}\}/gu)) {
        if (!references.has(match[1]!)) throw new Error('A referenced file was not selected')
      }
    }

    return {
      ...bot,
      files,
      memories: selected(bot.memories, choice.memories, (_, index) => index, 100),
      schedules: routines,
      skills: selected(bot.skills, choice.skills, byKey, 64),
    }
  })

  if (!bots.length) throw new Error('Choose at least one Bot')
  const chats = selected(manifest.chats, pick.chats.map(byKey), byKey, 100).map((chat) => {
    const choice = pick.chats.find(({ key }) => chat.key === key)!

    if (chat.members.some((key) => !botKeys.includes(key))) throw new Error('Incomplete group')

    return { ...chat, memories: [], schedules: schedules(chat.schedules, choice.schedules) }
  })

  return { ...manifest, bots, chats }
}
