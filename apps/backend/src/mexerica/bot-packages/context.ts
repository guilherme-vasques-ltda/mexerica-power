import { logError } from '@/lib/observability'

import { liveSource } from '../bot-packs/call-guard'
import { livePackItems } from '../bot-packs/items'

import { commandIn, commandPrompt, renderPackage } from './model'
import { mongoPackageStore } from './store'

import type { PackSource } from '../bot-packs/context'
import type { methodAccounts } from './method-accounts'
import type { InstalledPackage } from './model'
import type { PackageOwner, PackageStore } from './store'

/** Everything the rules read, injectable so they are tested without a database. */
export type PackageDeps = {
  /** The Bot a conversation belongs to: itself, or the Bot above a Task or a private topic. */
  source: (sessionId: string) => Promise<PackSource | null | undefined>
  store: PackageStore
  /** The services the Bot may use now, or null when they could not be read. */
  ready: (source: PackSource, userId?: string) => Promise<ReadonlySet<string> | null>
  methodAccounts?: typeof methodAccounts
  now: () => Date
}

/** Services from the same lists the Bot's own access comes from; this reads them and grants nothing. */
async function readyProviders(
  source: PackSource,
  userId = source.userId,
): Promise<ReadonlySet<string> | null> {
  try {
    const { selectedPackageCredentials } = await import('./selected-credentials')
    const [items, { credentials, microsoft }] = await Promise.all([
      livePackItems(source, new Set(['plugin', 'connector'])),
      selectedPackageCredentials(source, userId === source.userId),
    ])

    return new Set([
      ...items.map((item) =>
        item.kind === 'plugin'
          ? item.name.replace(/-[a-f0-9]{6}$/u, '')
          : item.name.replace(/^mexerica-/u, '').replace(/-\d+$/u, ''),
      ),
      ...credentials.map((entry) => entry.provider),
      ...microsoft.map((entry) => entry.provider),
    ])
  } catch (error) {
    logError('mexerica.bot_packages.connections_unread', error, { session_id: source.sessionId })

    return null
  }
}

export const livePackageDeps: PackageDeps = {
  source: liveSource,
  store: mongoPackageStore,
  ready: readyProviders,
  async methodAccounts(source) {
    const { methodAccounts } = await import('./method-accounts')

    return methodAccounts(source)
  },
  now: () => new Date(),
}

export type PackageContext = {
  source: PackSource
  owner: PackageOwner
  installed: InstalledPackage
}

export async function readPackage(
  sessionId: string,
  teamId: string,
  deps: PackageDeps = livePackageDeps,
): Promise<PackageContext | null> {
  const source = await deps.source(sessionId)

  if (source?.teamId !== teamId) return null
  const owner = { botId: source.sessionId, teamId, ownerId: source.userId }
  const installed = await deps.store.read(owner)

  return installed && { source, owner, installed }
}

/** The package block of the system prompt; empty for a Bot that came from no package, and when it could not be read: the turn goes on without it. */
export async function packageBlock(
  input: { sessionId: string; teamId: string },
  deps: PackageDeps = livePackageDeps,
): Promise<string> {
  try {
    const context = await readPackage(input.sessionId, input.teamId, deps)

    return context ? renderPackage(context.installed) : ''
  } catch (error) {
    logError('mexerica.bot_packages.block_unread', error, { session_id: input.sessionId })

    return ''
  }
}

/**
 * The message with its leading package command replaced by what the command asks for. Done before the
 * agent sees it: some agents answer a slash command they do not know instead of reading it.
 */
export async function withPackageCommand(
  text: string,
  input: { sessionId: string; teamId: string; userId?: string },
  deps: PackageDeps = livePackageDeps,
): Promise<string> {
  if (!text.trimStart().startsWith('/')) return text
  const context = await readPackage(input.sessionId, input.teamId, deps)
  const found = context && commandIn(text, context.installed.commands)

  if (!found) return text
  const ready = found.command.needs.length ? await deps.ready(context.source, input.userId) : null

  return commandPrompt(found.command, found.input, ready)
}
