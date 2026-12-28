import { botBundleSchema } from '@/lib/agent/bot-import/manifest'

import type { PackageDeps } from './context'
import type { InstalledPackage } from './model'

export const OWNER = { botId: 'bot-a', teamId: 'team-a', ownerId: 'ana' }

const SKILL = `---
name: write-reply
description: Drafts a reply in the shop's voice.
---

# Write a reply

Answer in two sentences.
`
const MAIL_SKILL = `---
name: read-inbox
description: Reads the inbox.
---

# Read the inbox
`

/** A made-up package with every element, one part of which needs a connection. */
export function packageManifest(over: { version?: string; bot?: object } = {}) {
  return {
    format: 'nuphos-bot-bundle',
    version: 1,
    source: {
      application: 'mexerica-package',
      packageId: 'shop-helper',
      version: over.version ?? '1.0.0',
    },
    requirements: [
      { provider: 'gmail', required: true, reason: 'Read the inbox' },
      { provider: 'notion', required: false, reason: 'Keep the replies' },
    ],
    bots: [
      {
        key: 'shop-helper',
        name: 'Shop helper',
        instructions: 'You help a small shop answer people.',
        greeting: 'Hi!',
        memories: ['Keep replies short.', 'Never promise a date.'],
        skills: [
          { key: 'write-reply', directory: 'skills/write-reply', version: '1.0.0' },
          {
            key: 'read-inbox',
            directory: 'skills/read-inbox',
            version: '1.0.0',
            needs: ['gmail'],
          },
        ],
        commands: [
          { key: 'reply', description: 'Drafts a reply', prompt: 'Use write-reply on the input.' },
          {
            key: 'inbox',
            description: 'Sums up the inbox',
            prompt: 'Use read-inbox.',
            needs: ['gmail'],
          },
        ],
        schedules: [
          {
            key: 'daily',
            name: 'Daily',
            prompt: 'Sum up the day.',
            requestedEnabled: true,
            timeZone: 'America/Sao_Paulo',
            schedule: { kind: 'cron', expression: '0 9 * * *' },
          },
        ],
        ...over.bot,
      },
    ],
  }
}

const bytes = (text: string) => new TextEncoder().encode(text)

export const packageFiles = (over: Record<string, string> = {}) =>
  new Map(
    Object.entries({
      'skills/write-reply/SKILL.md': SKILL,
      'skills/write-reply/tone.md': 'Warm and plain.',
      'skills/read-inbox/SKILL.md': MAIL_SKILL,
      ...over,
    }).map(([path, text]) => [path, bytes(text)]),
  )

export const packageArchive = (
  over: Parameters<typeof packageManifest>[0] = {},
  files: Record<string, string> = {},
) => ({ manifest: botBundleSchema.parse(packageManifest(over)), files: packageFiles(files) })

/** In-memory dependencies: the live rules with no database. Tasks under `bot-a` lead to it. */
export function fakePackageDeps(ready: string[] | null = []) {
  const rows = new Map<string, { teamId: string; ownerId: string; installed: InstalledPackage }>()
  const deps: PackageDeps & { rows: typeof rows; reads: () => number } = {
    rows,
    reads: () => reads,
    source: (sessionId) =>
      Promise.resolve({
        sessionId: sessionId === 'task-of-bot-a' ? 'bot-a' : sessionId,
        userId: 'ana',
        teamId: 'team-a',
        mcpServerIds: [],
      }),
    ready: () => {
      reads++

      return Promise.resolve(ready && new Set(ready))
    },
    now: () => new Date('2026-12-23T12:00:00Z'),
    store: {
      read: ({ botId, teamId, ownerId }) => {
        const row = rows.get(botId)

        return Promise.resolve(
          row?.teamId === teamId && row.ownerId === ownerId ? row.installed : null,
        )
      },
      install: ({ botId, teamId, ownerId }, installed) => {
        if (!rows.has(botId)) rows.set(botId, { teamId, ownerId, installed })

        return Promise.resolve()
      },
      replace: ({ botId, teamId, ownerId }, installed) => {
        const row = rows.get(botId)
        const same =
          row?.teamId === teamId &&
          row.ownerId === ownerId &&
          row.installed.revision === installed.revision - 1

        if (same) rows.set(botId, { teamId, ownerId, installed })

        return Promise.resolve(same)
      },
      list: (teamId, ownerId) =>
        Promise.resolve(
          [...rows]
            .filter(([, row]) => row.teamId === teamId && row.ownerId === ownerId)
            .map(([botId, row]) => ({
              botId,
              packageId: row.installed.packageId,
              version: row.installed.version,
            })),
        ),
    },
  }
  let reads = 0

  return deps
}
