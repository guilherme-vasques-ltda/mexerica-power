type Item = { needs?: string[] }
type Manifest = {
  requirements?: { provider: string }[]
  bots: {
    files: unknown[]
    memories: unknown[]
    skills: (Item & { key: string; version?: string })[]
    commands?: (Item & { key: string })[]
    schedules?: { connections?: string[] }[]
  }[]
  chats: unknown[]
}

const repeated = (keys: string[]) => new Set(keys).size !== keys.length

/** What a complete package (MEP-1935) may not hold, beyond the shape every import has. */
export function packageProblems({ requirements = [], bots, chats }: Manifest): string[] {
  const [bot] = bots

  if (!bot || bots.length !== 1 || chats.length)
    return ['Packages contain exactly one Bot and no chats']
  const commands = bot.commands ?? []
  const providers = requirements.map((requirement) => requirement.provider)
  const needs = [...bot.skills, ...commands].flatMap((item) => item.needs ?? [])
  const schedules = bot.schedules ?? []
  const rules: [boolean, string][] = [
    [bot.files.length > 0, 'Packages cannot contain working files'],
    [bot.memories.length > 30, 'Too many starting memories'],
    [bot.skills.some((skill) => !skill.version), 'Package skills require a version'],
    [repeated(commands.map((command) => command.key)), 'Duplicate command key'],
    [repeated(providers), 'Duplicate requirement'],
    [
      schedules.some(
        ({ connections }) =>
          connections &&
          (repeated(connections) || connections.some((provider) => !providers.includes(provider))),
      ),
      'Routine connections must be unique and listed in the requirements',
    ],
    [
      needs.some((provider) => !providers.includes(provider)),
      'A needed connection is not in the requirements',
    ],
  ]

  return rules.filter(([broken]) => broken).map(([, message]) => message)
}
