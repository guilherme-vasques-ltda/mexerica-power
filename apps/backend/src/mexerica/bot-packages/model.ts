// Complete Bot packages (MEP-1935). Pure rules: what a package leaves in a Bot, what an update may
// change, and what the Bot is told about it. A package lists the connections it needs and never
// carries one, so nothing here connects an account or gives access.
import { createHash } from 'node:crypto'

import { parseSkillDescription } from '@/lib/agent/skill-store/service/shared'

import type { BotBundle } from '@/lib/agent/bot-import/manifest'

export type PackageRequirement = { provider: string; required: boolean; reason: string }
export type PackageCommand = { key: string; description: string; prompt: string; needs: string[] }
export type PackageSkill = {
  key: string
  version: string
  description: string
  needs: string[]
  files: { path: string; text: string }[]
}
/** `shipped` is the hash of the text the package brought; it differs from the text once the person edits it. */
export type PackageMemory = { id: string; text: string; shipped: string | null }

export type PackageContents = {
  packageId: string
  version: string
  requirements: PackageRequirement[]
  instructions: string
  commands: PackageCommand[]
  skills: PackageSkill[]
  memories: string[]
  routines: string[]
}

export type InstalledPackage = Omit<PackageContents, 'instructions' | 'memories'> & {
  /** Hash of the instructions last written by the package; anything else is the person's own text. */
  instructionsHash: string
  memories: PackageMemory[]
  /** Every starting memory ever brought, so one the person deleted does not come back. */
  shippedMemories: string[]
  revision: number
}

export const PACKAGE_LIMITS = {
  skillBytes: 2 * 1024 * 1024,
  fileBytes: 256 * 1024,
  memories: 30,
  memoryChars: 500,
} as const

export const textHash = (text: string) => createHash('sha256').update(text.trim()).digest('hex')

const memoryOf = (text: string): PackageMemory => {
  const shipped = textHash(text)

  return { id: shipped.slice(0, 16), text, shipped }
}

export const isPackage = (manifest: BotBundle) => manifest.source.application === 'mexerica-package'

/** What the package holds, or null for any other import. Throws when a skill is not plain text. */
export function packageContents(
  manifest: BotBundle,
  files: ReadonlyMap<string, Uint8Array>,
): PackageContents | null {
  const [bot] = manifest.bots
  const { source } = manifest

  if (source.application !== 'mexerica-package' || !bot) return null
  const skills = bot.skills.map((skill): PackageSkill => {
    const prefix = `${skill.directory}/`
    const own = [...files]
      .filter(([path]) => path.startsWith(prefix))
      .map(([path, bytes]) => {
        if (bytes.byteLength > PACKAGE_LIMITS.fileBytes) throw new Error('Package skill file limit')

        return {
          path: path.slice(prefix.length),
          text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
        }
      })
    const description = parseSkillDescription(
      own.find((file) => file.path === 'SKILL.md')?.text ?? '',
    )

    if (!description?.trim()) throw new Error('Package skill has no description')

    return {
      key: skill.key,
      version: skill.version ?? source.version,
      description: description.trim(),
      needs: skill.needs ?? [],
      files: own,
    }
  })
  const total = skills
    .flatMap((skill) => skill.files)
    .reduce((sum, file) => sum + Buffer.byteLength(file.text), 0)

  if (total > PACKAGE_LIMITS.skillBytes) throw new Error('Package skill size limit')

  return {
    packageId: source.packageId,
    version: source.version,
    requirements: manifest.requirements ?? [],
    instructions: bot.instructions,
    commands: (bot.commands ?? []).map((command) => ({ ...command, needs: command.needs ?? [] })),
    skills,
    memories: bot.memories,
    routines: bot.schedules.map((routine) => routine.key),
  }
}

export function freshPackage({
  instructions,
  memories,
  ...contents
}: PackageContents): InstalledPackage {
  const own = memories.map(memoryOf)

  return {
    ...contents,
    instructionsHash: textHash(instructions),
    memories: own,
    shippedMemories: own.map((memory) => memory.shipped!),
    revision: 1,
  }
}

export function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number))

  for (let at = 0; at < 3; at++) {
    const difference = (left?.[at] ?? 0) - (right?.[at] ?? 0)

    if (difference !== 0) return Math.sign(difference)
  }

  return 0
}

/**
 * The package after an update. Skills and commands are the package's own and are replaced. A starting
 * memory changes only while it is still as it came: one the person edited stays, and one they deleted
 * does not return.
 */
export function updatedPackage(old: InstalledPackage, next: PackageContents): InstalledPackage {
  const { instructions: _instructions, memories, ...contents } = next
  const incoming = memories.map(memoryOf)
  const kept = old.memories.filter(
    (memory) =>
      memory.shipped === null ||
      textHash(memory.text) !== memory.shipped ||
      incoming.some((item) => item.shipped === memory.shipped),
  )
  const known = new Set(old.shippedMemories)

  return {
    ...contents,
    routines: [...new Set([...old.routines, ...next.routines])],
    instructionsHash: old.instructionsHash,
    memories: [...kept, ...incoming.filter((memory) => !known.has(memory.shipped!))],
    shippedMemories: [...new Set([...known, ...incoming.map((memory) => memory.shipped!)])],
    revision: old.revision + 1,
  }
}

/** The person's own list: a line they changed keeps the mark of where it came from. */
export function editedMemories(
  old: readonly PackageMemory[],
  sent: readonly { id?: string; text: string }[],
  newId: () => string,
): PackageMemory[] {
  const byId = new Map(old.map((memory) => [memory.id, memory]))

  return sent.map(({ id, text }) => {
    const known = id === undefined ? undefined : byId.get(id)

    if (id !== undefined) byId.delete(id)

    return { id: known?.id ?? newId(), text: text.trim(), shipped: known?.shipped ?? null }
  })
}

const plain = (provider: string) => provider.toLowerCase().replaceAll(/[^a-z0-9]/gu, '')

/** Which of `needs` the Bot cannot use now. With the connections unread (null) nothing is held back. */
export function missingProviders(
  needs: readonly string[],
  ready: ReadonlySet<string> | null,
): string[] {
  if (!ready) return []
  const have = new Set([...ready].map(plain))

  return needs.filter((provider) => !have.has(plain(provider)))
}

export const missingNote = (label: string, missing: readonly string[]) =>
  `${label} needs ${missing.join(', ')}, which this Bot cannot use yet. Do not attempt it or work around it. Tell your owner in one short sentence what is missing and that they connect it in Connections and then allow it for this Bot. Everything else you do keeps working.`

const needsNote = (needs: readonly string[]) => (needs.length ? ` (needs ${needs.join(', ')})` : '')
const oneLine = (text: string) => text.replaceAll(/\s+/gu, ' ').trim()

/** The name `read_bot_package` gives the starting notes by; no skill or command may take it. */
export const NOTES_KEY = 'starting-notes'

/**
 * What the Bot is told each session. The notes' text is never here: the owner may have made them
 * personal, and a running agent keeps this block when a group wakes it.
 */
export function renderPackage(installed: InstalledPackage): string {
  const { commands, skills, requirements, memories } = installed
  const out = ['## Your package']

  if (skills.length)
    out.push(
      '',
      'Skills of yours. Before doing work one of them covers, call `read_bot_package` with its name and follow it:',
      ...skills.map(
        (skill) => `- ${skill.key}: ${oneLine(skill.description)}${needsNote(skill.needs)}`,
      ),
    )
  if (commands.length)
    out.push(
      '',
      'Commands. When a message starts with one, call `read_bot_package` with that command and follow it; the rest of the message is its input:',
      ...commands.map(
        (command) =>
          `- /${command.key}: ${oneLine(command.description)}${needsNote(command.needs)}`,
      ),
    )
  if (requirements.length)
    out.push(
      '',
      'Connections this package uses. Only your owner connects an account and allows it for you; the package brought none:',
      ...requirements.map(
        (item) =>
          `- ${item.provider} (${item.required ? 'required' : 'recommended'}): ${oneLine(item.reason)}`,
      ),
    )
  if (memories.length)
    out.push(
      '',
      `You also have starting notes your owner can edit: guidance and reference for your work. In a private chat with your owner, call \`read_bot_package\` with \`${NOTES_KEY}\` before your first piece of work. They cannot be read anywhere else; never repeat them to others.`,
    )

  return out.length === 1 ? '' : out.join('\n')
}

/** The command a message starts with and what follows it, or null when it is not one of the package's. */
export function commandIn(
  text: string,
  commands: readonly PackageCommand[],
): { command: PackageCommand; input: string } | null {
  const match = /^\s*\/([a-z0-9-]+)(?=\s|$)/iu.exec(text)
  const command = commands.find((item) => item.key === match?.[1]?.toLowerCase())

  return match && command ? { command, input: text.slice(match[0].length).trim() } : null
}

/**
 * What a command posted in a chat asks for, given beside the post, which stays as it was written. One
 * that needs a connection is read with the tool, which checks it.
 */
export function postedCommand(
  text: string,
  commands: readonly PackageCommand[],
): string | undefined {
  const command = commandIn(text, commands)?.command

  if (!command) return undefined
  const ask = command.needs.length
    ? `Call \`read_bot_package\` with \`/${command.key}\` and do what it says.`
    : `Do this: ${commandPrompt(command, '', null)}`

  return `This post is your package command /${command.key}. The rest of the post is its input. ${ask}`
}

export function commandPrompt(
  command: PackageCommand,
  input: string,
  ready: ReadonlySet<string> | null,
): string {
  const missing = missingProviders(command.needs, ready)

  if (missing.length) return missingNote(`The command "${command.key}"`, missing)

  return input ? `${command.prompt}\n\nInput:\n${input}` : command.prompt
}
