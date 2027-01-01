// A copy of a bot (MEP-180 S10), as a bundle the bot import already reads: its instructions, private
// memories and schedules. Nothing that unlocks anything goes in: no credential, connection key,
// webhook secret, token or session key, and text that carries one is masked first.
import { strToU8, zipSync } from 'fflate'

import { botBundleSchema } from '@/lib/agent/bot-import/manifest'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { db } from '@/lib/db'
import { redactSecrets } from '@/lib/secrets/scan'

import type { BotBundle } from '@/lib/agent/bot-import/manifest'
import type { AgentConversation } from '@/lib/agent/db'

/** The import format's own limits, so the copy always goes back in. */
const MAX = {
  instructions: 8000,
  memories: 100,
  memory: 500,
  prompt: 8000,
  name: 120,
  schedules: 64,
  manualTasks: 100,
}

/**
 * The bot's memories read by the collection's name, as the erasure reads them: the memory provider's
 * own store stays behind its SPI, whose list has no way to ask for one bot's memories.
 */
const agentMemories = () => db().collection<{ text?: string }>('agent_memories')

const slug = (text: string, fallback: string) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
    .join('-')
    .slice(0, 48)
    .replace(/-$/u, '') || fallback

/** Masked before any limit is applied: a cut never splits a secret, and a mask that grows the text
 * past a limit leaves the item out instead of failing the whole copy. */
const masked = async (text: string | undefined) => (await redactSecrets(text ?? '')).redacted.trim()

const named = async (text: string | undefined, fallback: string) =>
  (await masked(text)).slice(0, MAX.name).trim() || fallback

async function memoriesOf(bot: AgentConversation) {
  const filter = {
    disabledAt: { $exists: false },
    forgottenAt: { $exists: false },
    $or: [{ validUntil: { $exists: false } }, { validUntil: { $gt: new Date() } }],
    feedback: { $ne: 'wrong' },
    teamId: bot.teamId,
    scope: 'personal' as const,
    type: 'fact' as const,
    ownerUserId: bot.userId,
    restrictedToSessionId: bot.sessionId,
  }
  // Only as many as the format takes are read: the newest ones.
  const rows = await agentMemories()
    .find(filter, { projection: { text: 1 } })
    .sort({ createdAt: -1 })
    .limit(MAX.memories)
    .toArray()
  const texts = await Promise.all(rows.map((row) => masked(row.text)))
  const kept = texts.filter((text) => text && text.length <= MAX.memory)
  const total =
    rows.length < MAX.memories ? rows.length : await agentMemories().countDocuments(filter)

  return { kept: kept.toReversed(), left: total - kept.length }
}

async function schedulesOf(bot: AgentConversation) {
  // Only what a schedule is made of is read: a webhook's secret or an account binding never is.
  const read = MAX.schedules + MAX.manualTasks
  const triggers = await agentTriggers()
    .find(
      { targetSessionId: bot.sessionId },
      {
        projection: {
          name: 1,
          triggerType: 1,
          cronExpression: 1,
          timeZone: 1,
          messageTemplate: 1,
          stopPoints: 1,
          enabled: 1,
          packageConnections: 1,
        },
      },
    )
    .sort({ createdAt: 1 })
    .limit(read)
    .toArray()
  const schedules: BotBundle['bots'][number]['schedules'] = []
  const manualTasks: BotBundle['bots'][number]['manualTasks'] = []
  const keys = new Set<string>()
  let left =
    triggers.length < read
      ? 0
      : (await agentTriggers().countDocuments({ targetSessionId: bot.sessionId })) - read

  for (const trigger of triggers) {
    if (trigger.packageConnections !== undefined) {
      left++
      continue
    }
    const name = await named(trigger.name, 'Rotina')
    // The bundle has no field for stop points: they go on in the instructions, never lost.
    const prompt = await masked(
      [
        trigger.messageTemplate,
        ...(trigger.stopPoints?.length ? ['', 'Stop and ask me before:'] : []),
        ...(trigger.stopPoints ?? []).map((point) => `- ${point}`),
      ].join('\n'),
    )

    const cron = trigger.triggerType === 'cron' && trigger.cronExpression
    const room = cron ? schedules.length < MAX.schedules : manualTasks.length < MAX.manualTasks

    if (!prompt || prompt.length > MAX.prompt || !room) {
      left++
      continue
    }
    if (cron && trigger.cronExpression) {
      const base = slug(name, 'rotina')
      let key = base
      let n = 1

      while (keys.has(key)) key = `${base}-${++n}`
      keys.add(key)
      schedules.push({
        key,
        name,
        prompt,
        requestedEnabled: trigger.enabled,
        timeZone: trigger.timeZone ?? 'UTC',
        schedule: { kind: 'cron', expression: trigger.cronExpression.slice(0, 200) },
      })
    } else manualTasks.push({ name, prompt, reason: 'Set this up again by hand' })
  }

  return { schedules, manualTasks, left }
}

/** The bot as a bundle ZIP, and what did not fit the import format's limits. */
export async function botBackup(bot: AgentConversation, at: Date) {
  const memories = await memoriesOf(bot)
  const { schedules, manualTasks, left } = await schedulesOf(bot)
  const instructions = await masked(bot.instructions)
  const name = await named(bot.title, 'Bot')
  const draft = {
    format: 'nuphos-bot-bundle',
    version: 1,
    source: { application: 'mexerica-backup', exportedAt: at.toISOString() },
    bots: [
      {
        key: slug(name, 'bot'),
        name,
        instructions: instructions.slice(0, MAX.instructions),
        memories: memories.kept,
        schedules,
        manualTasks,
      },
    ],
  }
  const manifest = botBundleSchema.parse(draft)

  return {
    bytes: zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest, null, 2)) }),
    left: {
      memories: memories.left,
      routines: left,
      instructionCharacters: Math.max(0, instructions.length - MAX.instructions),
    },
  }
}
