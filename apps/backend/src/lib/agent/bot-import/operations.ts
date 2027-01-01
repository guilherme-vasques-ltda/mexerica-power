// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { derivedAvatar } from '@/lib/agent/bot-avatars'
import { createBot } from '@/lib/agent/bots'
import {
  agentConversations,
  getConversationBySessionId,
  updateBotSelf,
  upsertConversationShell,
} from '@/lib/agent/db'
import { addChannelAgent } from '@/lib/agent/db/channels'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { getMemoryProvider } from '@/lib/agent/memory-slots'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { isOpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import { AppError } from '@/lib/errors'
import { storeAvatar } from '@/lib/identity/avatar-upload'
import { isMigration } from '@/mexerica/bot-migration/contract'
import { ImportRecovery } from '@/mexerica/bot-migration/recovery'
import { installMigrationSkills } from '@/mexerica/bot-migration/skills'
import { installPackage } from '@/mexerica/bot-packages/install'
import { isPackage } from '@/mexerica/bot-packages/model'
import { assertNoSecretInInstructions } from '@/mexerica/instruction-secrets'

import { ImportScheduleFailure } from './batch'
import { importedFileReferences, importBotFiles } from './files'
import { startFirstTurn } from './first-turn'
import { shipsRoutinesOff } from './manifest'
import { triggerKind, waitingRoutineFact, waitsForConnection } from './routine-trigger'
import { saveTemplateOrigin } from './template-origin'

import type { BotBundleArchive } from './archive'
import type { ImportBatch, ImportItem, ImportOperations, ImportOwner } from './batch'
import type { ImportedBot, ImportedChat } from './manifest'
import type { CreatedTrigger } from '@/lib/agent/message-created-triggers'

export async function checkImportDestination(owner: ImportOwner) {
  const runtime = await requireRuntimeInstance(owner.teamId, owner.runtimeId, owner.userId)

  // A Bot is only recorded against its runtime, so one that is paused or offline takes it too;
  // its workspace files need the runtime up, which the preview checks when there are any.
  if (runtime.status !== 'active' || runtime.provider !== owner.agentRuntime)
    throw new AppError(
      409,
      'import_destination_unavailable',
      'The selected agent is not currently available',
    )
  if (!isOpenAbProvider(owner.agentRuntime))
    throw new AppError(400, 'invalid_import_target', 'Unsupported destination agent')

  return runtime
}

async function saveFacts(batch: ImportBatch, item: ImportItem, memories: string[]) {
  const records = getMemoryProvider('native')?.records

  if (!records?.importFacts) throw new Error('Private memory import is unavailable')
  await records.importFacts({
    userId: batch.userId,
    teamId: batch.teamId,
    conversationId: item.sessionId,
    facts: memories,
  })
}

export async function importedRoutines(
  batch: Pick<ImportBatch, 'id' | 'userId' | 'teamId' | 'manifest'>,
  item: Pick<ImportItem, 'kind' | 'key' | 'sessionId' | 'privateChatId'>,
  source: ImportedBot | ImportedChat,
  enabled: boolean,
) {
  const { createTrigger } = await import('@/lib/agent/trigger-service')
  const warnings = source.manualTasks.map((task) => `${task.name}: ${task.reason}`)
  const created: CreatedTrigger[] = []
  const waiting: { name: string; fact: string }[] = []

  for (const routine of source.schedules) {
    const kind = triggerKind(routine)

    if (!kind) {
      warnings.push(`${routine.name}: this schedule requires manual setup`)
      continue
    }
    const messageTemplate =
      'files' in source
        ? importedFileReferences(routine.prompt, source.files, item.sessionId)
        : routine.prompt

    try {
      const trigger = await createTrigger(
        {
          name: routine.name,
          ...kind,
          targetSessionId: item.sessionId,
          messageTemplate,
          enabled: !shipsRoutinesOff(batch.manifest) && enabled && routine.requestedEnabled,
          ...(isPackage(batch.manifest) && routine.connections
            ? { packageConnections: routine.connections, packageChatId: item.privateChatId }
            : {}),
          dedupeKey: `bot-import:${batch.id}:${item.kind}:${item.key}:${routine.key}`,
        },
        { userId: batch.userId, teamId: batch.teamId, source: 'user', via: 'bot_import' },
      )

      if (trigger.id) created.push({ id: trigger.id, name: trigger.name })
    } catch (error) {
      // An event needs its owner's account connected; the Bot keeps the routine until it is.
      if (kind.triggerType === 'composio' && waitsForConnection(error)) {
        warnings.push(`${routine.name}: ${error.message}`)
        waiting.push({
          name: routine.name,
          fact: waitingRoutineFact(routine, messageTemplate),
        })
        continue
      }
      throw new ImportScheduleFailure()
    }
  }

  return { warnings, created, waiting }
}

async function saveAvatar(
  batch: ImportBatch,
  item: ImportItem,
  source: ImportedBot,
  archive: BotBundleArchive,
) {
  if (!source.avatar) return
  const bytes = archive.files.get(source.avatar)
  const bot = await getConversationBySessionId(item.sessionId)

  if (!bytes || !bot?._id || bot.userId !== batch.userId || bot.teamId !== batch.teamId)
    throw new Error('Bot avatar destination not found')
  if (isMigration(batch.manifest) && bot.avatar !== derivedAvatar(item.sessionId)) return
  const avatar = await storeAvatar(bot._id.toHexString(), bytes)

  if (!(await updateBotSelf(item.sessionId, batch.userId, batch.teamId, { avatar }, 'bot_import')))
    throw new Error('Bot avatar could not be saved')
}

export function importOperations(
  batch: ImportBatch,
  archive: BotBundleArchive,
  save: ImportOperations['save'],
): ImportOperations {
  return {
    checkAccess: async (owner) => {
      await checkImportDestination(owner)
    },
    save,
    bot: async (source, item, enable) => {
      const { agentRuntime } = batch

      if (!isOpenAbProvider(agentRuntime)) throw new Error('Unsupported destination')
      await assertNoSecretInInstructions(source.instructions)
      const existing = await getConversationBySessionId(item.sessionId)

      const migration = isMigration(batch.manifest)
      const instructions = importedFileReferences(source.instructions, source.files, item.sessionId)

      const recovery = new ImportRecovery()

      await recovery.run(async () => {
        if (!existing)
          await createBot(
            batch.userId,
            batch.teamId,
            false,
            {
              migration,
              recovery,
              // Create the Bot with its instructions. A retry preserves edits made since.
              instructions,
              credentialAccess: noConversationCredentials(batch.userId),
              ...(migration
                ? {
                    initialModel: batch.selection?.models?.find(({ key }) => key === source.key)
                      ?.model,
                  }
                : {}),
              source: { via: 'bot_import' },
              // Imported instructions never inherit access to the owner’s accounts.
              madeByOwner: false,
              title: source.name,
              runtimeId: batch.runtimeId,
              agentRuntime,
            },
            item.sessionId,
          )
        else if (
          existing.userId !== batch.userId ||
          existing.teamId !== batch.teamId ||
          (migration && (!existing.migratedBot || !existing.avatar))
        )
          throw new Error('Destination ownership changed')

        const owner = { botId: item.sessionId, teamId: batch.teamId, ownerId: batch.userId }

        if (isPackage(batch.manifest))
          await installPackage(owner, archive, undefined, recovery.pack)
        else await installMigrationSkills(owner, source, archive, recovery.pack)
        await importBotFiles(batch, item, source, archive, save)
      })
      await saveTemplateOrigin(batch, item)
      await saveAvatar(batch, item, source, archive)
      if (!isPackage(batch.manifest) && source.memories.length)
        await saveFacts(batch, item, source.memories)
      const { warnings, created, waiting } = await importedRoutines(batch, item, source, enable)

      if (waiting.length)
        await saveFacts(
          batch,
          item,
          waiting.map((routine) => routine.fact),
        )

      if (item.privateChatId) {
        await upsertConversationShell({
          sessionId: item.privateChatId,
          userId: batch.userId,
          teamId: batch.teamId,
          title: '',
          firstMessage: '',
          kind: 'channel',
        })
        await addChannelAgent(item.privateChatId, item.sessionId)
        if (!migration && source.greeting)
          await startFirstTurn(
            batch,
            { ...item, privateChatId: item.privateChatId },
            { ...source, greeting: source.greeting },
            created,
            waiting.map((routine) => routine.name),
          )
      }

      return warnings
    },
    chat: async (source, item, members, lead, enable) => {
      const existing = await getConversationBySessionId(item.sessionId)
      const migration = isMigration(batch.manifest)

      if (!existing && migration && item.groupReady)
        throw new Error('Destination group was removed')
      if (
        existing &&
        (existing.userId !== batch.userId ||
          existing.teamId !== batch.teamId ||
          existing.kind !== 'channel')
      )
        throw new Error('Destination ownership changed')
      await assertNoSecretInInstructions(source.instructions)
      await upsertConversationShell({
        sessionId: item.sessionId,
        userId: batch.userId,
        teamId: batch.teamId,
        title: source.name,
        firstMessage: '',
        kind: 'channel',
        ...(migration ? { importedGroup: { lead }, instructions: source.instructions } : {}),
      })
      if (!migration || !item.groupReady)
        for (const sessionId of members) await addChannelAgent(item.sessionId, sessionId)
      if (migration && !item.groupReady) {
        item.groupReady = true
        await save(item)
      }
      if (!migration) {
        await agentConversations().updateOne(
          { sessionId: item.sessionId, userId: batch.userId, teamId: batch.teamId },
          {
            $set: {
              group: true,
              instructions: source.instructions,
              ...(lead ? { leadAgentSessionId: lead } : {}),
            },
            ...(!lead ? { $unset: { leadAgentSessionId: '' } } : {}),
          },
        )
        for (const sessionId of members)
          await saveFacts(batch, { ...item, sessionId }, source.memories)
      }

      const selectedMembers = source.members.filter((key) => batch.selection?.botKeys.includes(key))
      const incomplete = members.length < selectedMembers.length || Boolean(source.lead && !lead)
      const warnings = incomplete
        ? ['Group schedules were not created because a selected member or lead is missing']
        : (await importedRoutines(batch, item, source, enable)).warnings

      return warnings
    },
  }
}
