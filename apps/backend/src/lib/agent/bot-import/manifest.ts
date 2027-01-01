// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bundlePath } from '@/mexerica/bot-packages/bundle-path'
import { z } from 'zod'

import { isMigration, migrationSource, validMigration } from '@/mexerica/bot-migration/contract'
import { packageProblems } from '@/mexerica/bot-packages/manifest-rules'

export const BUNDLE_VERSION = 1
export const BUNDLE_LIMITS = {
  uploadBytes: 100_000_000,
  expandedBytes: 500 * 1024 * 1024,
  fileBytes: 25 * 1024 * 1024,
  manifestBytes: 5 * 1024 * 1024,
  entries: 10_000,
  ratio: 100,
} as const

const key = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(64)
const name = z.string().trim().min(1).max(120)
const instruction = z.string().max(8000)
const semver = z
  .string()
  .regex(/^\d+\.\d+\.\d+$/)
  .max(64)
/** Mexerica (MEP-1935): the requirements a skill or command cannot work without. */
const needs = z.array(key).max(16).optional()
const memory = z.string().trim().min(1).max(500)

export { bundlePath } from '@/mexerica/bot-packages/bundle-path'

const path = z.string().refine(bundlePath, 'Unsafe bundle path')
const timeZone = z
  .string()
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value }).format()

      return true
    } catch {
      return false
    }
  }, 'Invalid IANA time zone')

const schedule = z
  .object({
    key,
    name,
    prompt: instruction.min(1),
    requestedEnabled: z.boolean().default(false),
    connections: z.array(key).max(16).optional(),
    timeZone,
    schedule: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('cron'), expression: z.string().min(1).max(200) }).strict(),
      z
        .object({
          kind: z.literal('interval'),
          seconds: z
            .number()
            .int()
            .min(180)
            .max(365 * 86400),
        })
        .strict(),
      // An email or calendar event of the owner's connected account, e.g. `gmail.new_message`.
      // The event is checked on import, so a bundle naming one this server lacks still imports.
      z
        .object({
          kind: z.literal('event'),
          event: z.string().min(1).max(100),
          config: z
            .record(z.string().max(100), z.union([z.string().max(500), z.number()]))
            .optional(),
          payloadFilters: z
            .array(
              z
                .object({
                  path: z.string().min(1).max(200),
                  in: z.array(z.string().min(1).max(500)).max(50).optional(),
                  notIn: z.array(z.string().min(1).max(500)).max(50).optional(),
                })
                .strict(),
            )
            .max(16)
            .optional(),
        })
        .strict(),
    ]),
  })
  .strict()

const manualTask = z.object({ name, prompt: instruction, reason: z.string().max(1000) }).strict()
const setup = {
  key,
  name,
  instructions: instruction.default(''),
  memories: z.array(memory).max(100).default([]),
  schedules: z.array(schedule).max(64).default([]),
  manualTasks: z.array(manualTask).max(100).default([]),
}

const bot = z
  .object({
    ...setup,
    avatar: path.optional(),
    /** Its first words in the new private chat, posted in its own name. */
    greeting: z.string().trim().min(1).max(2000).optional(),
    skills: z
      .array(
        z
          .object({
            key,
            directory: path,
            version: z
              .string()
              .regex(/^\d+\.\d+\.\d+$/)
              .max(64)
              .optional(),
            needs,
          })
          .strict(),
      )
      .max(64)
      .default([]),
    /** Mexerica (MEP-1935): `/key` in a message to the Bot; only in a complete package. */
    commands: z
      .array(
        z
          .object({
            key,
            description: z.string().trim().min(1).max(300),
            prompt: instruction.min(1),
            needs,
          })
          .strict(),
      )
      .max(32)
      .optional(),
    files: z
      .array(z.object({ path, destination: path }).strict())
      .max(5000)
      .default([]),
  })
  .strict()

const chat = z
  .object({
    ...setup,
    members: z.array(key).min(1).max(100),
    lead: key.optional(),
  })
  .strict()

const exportedBot = <T extends string>(application: T) =>
  z
    .object({
      application: z.literal(application),
      exportedAt: z.string().datetime({ offset: true }),
    })
    .strict()

export const botBundleSchema = z
  .object({
    format: z.literal('nuphos-bot-bundle'),
    version: z.literal(BUNDLE_VERSION),
    source: z.discriminatedUnion('application', [
      migrationSource,
      exportedBot('nuphos-bot'),
      exportedBot('grok-bot'),
      exportedBot('mexerica-backup'),
      // Mexerica (MEP-1935): a complete Bot package. An older server refuses it whole.
      z
        .object({ application: z.literal('mexerica-package'), packageId: key, version: semver })
        .strict(),
      z
        .object({
          application: z.literal('nuphos-template'),
          templateId: key,
          version: z
            .string()
            .regex(/^\d+\.\d+\.\d+$/)
            .max(64),
        })
        .strict(),
    ]),
    requirements: z
      .array(
        z
          .object({
            provider: key,
            required: z.boolean(),
            reason: z.string().trim().min(1).max(1000),
          })
          .strict(),
      )
      .max(64)
      .optional(),
    bots: z.array(bot).min(1).max(100),
    chats: z.array(chat).max(100).default([]),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.source.application === 'nuphos-bot') {
      const [entry] = value.bots

      if (
        !entry ||
        value.bots.length !== 1 ||
        value.chats.length ||
        entry.files.length ||
        entry.memories.length ||
        entry.greeting
      ) {
        context.addIssue({ code: 'custom', message: 'Expected one Bot without private data' })
      }
    }
    if (value.source.application === 'nuphos-template') {
      if (value.bots.length !== 1 || value.chats.length)
        context.addIssue({
          code: 'custom',
          message: 'Templates contain exactly one Bot and no chats',
        })
      for (const item of value.bots) {
        if (item.memories.length || item.files.length)
          context.addIssue({
            code: 'custom',
            message: 'Templates cannot contain memories or working files',
          })
        if (item.skills.some((skill) => !skill.version))
          context.addIssue({ code: 'custom', message: 'Template skills require a package version' })
      }
    } else if (value.source.application === 'mexerica-package') {
      for (const message of packageProblems(value)) context.addIssue({ code: 'custom', message })
    } else if (value.requirements) {
      context.addIssue({ code: 'custom', message: 'Requirements are only supported for templates' })
    }
    if (
      value.source.application !== 'mexerica-package' &&
      (value.bots.some((item) => item.commands || item.skills.some((skill) => skill.needs)) ||
        [...value.bots, ...value.chats].some((item) =>
          item.schedules.some((routine) => routine.connections),
        ))
    )
      context.addIssue({ code: 'custom', message: 'Package tools are only supported for packages' })
    if (isMigration(value) && !validMigration(value))
      context.addIssue({ code: 'custom', message: 'Invalid external Bot migration' })
    const unique = (keys: string[], label: string) => {
      if (new Set(keys).size !== keys.length)
        context.addIssue({ code: 'custom', message: `Duplicate ${label} key` })
    }

    unique(
      value.bots.map((item) => item.key),
      'Bot',
    )
    unique(
      value.chats.map((item) => item.key),
      'chat',
    )
    const bots = new Set(value.bots.map((item) => item.key))

    for (const item of [...value.bots, ...value.chats]) {
      unique(
        item.schedules.map((routine) => routine.key),
        'schedule',
      )
    }
    for (const item of value.bots) {
      unique(
        item.skills.map((skill) => skill.key),
        'skill',
      )
      unique(
        item.files.map((file) => file.destination.normalize('NFC').toLowerCase()),
        'file',
      )
    }
    for (const item of value.chats) {
      unique(item.members, 'member')
      if (item.members.some((member) => !bots.has(member)))
        context.addIssue({ code: 'custom', message: 'Chat member is not an exported Bot' })
      if (item.lead && !item.members.includes(item.lead))
        context.addIssue({ code: 'custom', message: 'Chat lead is not a member' })
    }
  })

export type BotBundle = z.infer<typeof botBundleSchema>

/** Catalog and migrated routines always arrive paused. */
export const shipsRoutinesOff = (bundle: BotBundle) =>
  isMigration(bundle) ||
  bundle.source.application === 'nuphos-bot' ||
  bundle.source.application === 'nuphos-template' ||
  bundle.source.application === 'mexerica-package'
export type ImportedBot = BotBundle['bots'][number]
export type ImportedChat = BotBundle['chats'][number]
