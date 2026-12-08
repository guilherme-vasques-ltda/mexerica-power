import { db } from '@/lib/db'

import type { NumberChoices, WhatsappSettings } from './settings'
import type { TurnRefusal } from './turn-runtime'

/**
 * One bot's WhatsApp number. `off`: nothing linked. `pairing`: a QR or code is open. `connected`
 * and `reconnecting`: linked; the bridge holds or is reopening the socket. `needs-reconnect`: the
 * phone unlinked the device or WhatsApp refused it; the old session is gone.
 */
export const NUMBER_STATES = [
  'off',
  'pairing',
  'connected',
  'reconnecting',
  'needs-reconnect',
] as const
export type NumberState = (typeof NUMBER_STATES)[number]

export type WhatsappNumber = {
  botId: string
  teamId: string
  ownerId: string
  state: NumberState
  maskedNumber: string | null
  pairedAt: Date | null
  pairingUntil: Date | null
  settings: Partial<WhatsappSettings>
  /** Days the inbox keeps messages (7, 30 or 90); read through `retentionOf`. */
  retentionDays?: number | null
  /** The reply pace the person set; read through `replyLimitsOf`. */
  replyLimits?: Partial<Record<string, number>> | null
  /** The bot's tools may read history imported from the phone; off unless the owner turns it on. */
  botReadsHistory?: boolean
  risk: { version: number; acceptedAt: Date } | null
  /** Grows with every pairing and every disconnect; bridge events carry the one they belong to. */
  generation: number
  /** A generation turned off here without the bridge: its socket is stopped on the next link. */
  pendingStop?: number | null
  /** Rises with every change of where and how the bot may reply: choices and marked contacts. */
  policyRev?: number
  /** Contacts the bot may answer on its own (`reply-list.ts`); none while it is missing. */
  replyTo?: string[]
  /** Why the bot's last WhatsApp turn did not run (`turn-runtime.ts`); cleared once one runs. */
  turnRefusal?: { reason: TurnRefusal; at: Date } | null
  updatedAt: Date
}

/** `settings.power`, `replyLimits.perMinute`…: one path per value sent. */
function choicePaths(choices: NumberChoices) {
  const paths: Record<string, unknown> = {}

  for (const group of ['settings', 'replyLimits'] as const)
    for (const [name, value] of Object.entries(choices[group] ?? {}))
      if (value !== undefined) paths[`${group}.${name}`] = value
  if (choices.retentionDays) paths.retentionDays = choices.retentionDays
  if (choices.botReadsHistory !== undefined) paths.botReadsHistory = choices.botReadsHistory

  return paths
}

export type NumberStore = {
  get(botId: string): Promise<WhatsappNumber | null>
  /** Creates the record on first use, keeping what exists. */
  ensure(base: Pick<WhatsappNumber, 'botId' | 'teamId' | 'ownerId'>): Promise<WhatsappNumber>
  update(
    botId: string,
    patch: Partial<Omit<WhatsappNumber, 'botId' | 'teamId' | 'ownerId'>>,
  ): Promise<WhatsappNumber | null>
  /**
   * Sets only the named choices, each on its own path, so two people changing different ones at
   * once never write back each other's old value; with none, only raises `policyRev`.
   */
  setChoices(botId: string, choices: NumberChoices): Promise<WhatsappNumber | null>
  /** Updates only while the number is in one of `states` and this generation; else null. */
  updateIf(
    botId: string,
    where: { states: readonly NumberState[]; generation: number },
    patch: Partial<Omit<WhatsappNumber, 'botId' | 'teamId' | 'ownerId'>>,
  ): Promise<WhatsappNumber | null>
  /**
   * Deletes the record of this generation, keeping only its next generation, so a restored bot
   * never reuses one; a late call for an older generation changes nothing.
   */
  remove(botId: string, generation: number): Promise<boolean>
  /** Clears the pending stop only while it is still this generation's. */
  clearPendingStop(botId: string, generation: number): Promise<void>
  /** Numbers the bridge should hold after a restart, or whose pairing must be closed. */
  live(): Promise<WhatsappNumber[]>
  /** Every record, for the periodic check of deleted bots and owners who left. */
  all(): AsyncIterable<WhatsappNumber>
}

const LIVE: NumberState[] = ['pairing', 'connected', 'reconnecting']

function blank(base: Pick<WhatsappNumber, 'botId' | 'teamId' | 'ownerId'>): WhatsappNumber {
  return {
    ...base,
    state: 'off',
    maskedNumber: null,
    pairedAt: null,
    pairingUntil: null,
    settings: {},
    risk: null,
    generation: 0,
    updatedAt: new Date(),
  }
}

type NumberDoc = Omit<WhatsappNumber, 'botId'> & { _id: string; retired?: true }

const toNumber = ({ _id, retired: _retired, ...rest }: NumberDoc): WhatsappNumber => ({
  botId: _id,
  ...rest,
  generation: rest.generation ?? 0,
})

const ACTIVE = { retired: { $ne: true as const } }
const atGeneration = (generation: number) =>
  generation === 0
    ? { $or: [{ generation: 0 }, { generation: { $exists: false } }] }
    : { generation }

export const whatsappNumberCollection = () =>
  db().collection<NumberDoc>('mexerica_whatsapp_numbers')

let indexes: Promise<unknown> | undefined

export function mongoNumberStore(): NumberStore {
  const ready = () => {
    indexes ??= whatsappNumberCollection()
      .createIndex({ state: 1 })
      .catch((error: unknown) => {
        indexes = undefined
        throw error
      })

    return indexes
  }

  return {
    async get(botId) {
      const doc = await whatsappNumberCollection().findOne({ _id: botId, ...ACTIVE })

      return doc ? toNumber(doc) : null
    },
    async ensure(base) {
      await ready()
      const { botId, generation: _generation, ...fresh } = blank(base)

      for (;;) {
        const revived = await whatsappNumberCollection().findOneAndUpdate(
          { _id: botId, retired: true },
          { $set: fresh, $unset: { retired: '' } },
          { returnDocument: 'after' },
        )

        if (revived) return toNumber(revived)
        const doc = await whatsappNumberCollection().findOneAndUpdate(
          { _id: botId },
          { $setOnInsert: { ...fresh, generation: 0 } },
          { upsert: true, returnDocument: 'after' },
        )

        if (doc && !doc.retired) return toNumber(doc)
      }
    },
    async update(botId, patch) {
      const doc = await whatsappNumberCollection().findOneAndUpdate(
        { _id: botId, ...ACTIVE },
        { $set: { ...patch, updatedAt: new Date() } },
        { returnDocument: 'after' },
      )

      return doc ? toNumber(doc) : null
    },
    async setChoices(botId, choices) {
      const doc = await whatsappNumberCollection().findOneAndUpdate(
        { _id: botId, ...ACTIVE },
        { $set: { ...choicePaths(choices), updatedAt: new Date() }, $inc: { policyRev: 1 } },
        { returnDocument: 'after' },
      )

      return doc ? toNumber(doc) : null
    },
    async updateIf(botId, { states, generation }, patch) {
      const doc = await whatsappNumberCollection().findOneAndUpdate(
        {
          _id: botId,
          ...ACTIVE,
          state: { $in: [...states] },
          ...atGeneration(generation),
        },
        { $set: { ...patch, updatedAt: new Date() } },
        { returnDocument: 'after' },
      )

      return doc ? toNumber(doc) : null
    },
    async remove(botId, generation) {
      const { matchedCount } = await whatsappNumberCollection().replaceOne(
        { _id: botId, ...ACTIVE, ...atGeneration(generation) },
        { retired: true, generation: generation + 1 } as unknown as NumberDoc,
      )

      return matchedCount > 0
    },
    async clearPendingStop(botId, generation) {
      await whatsappNumberCollection().updateOne(
        { _id: botId, pendingStop: generation },
        { $set: { pendingStop: null } },
      )
    },
    async live() {
      await ready()

      return (
        await whatsappNumberCollection()
          .find({ state: { $in: LIVE } })
          .toArray()
      ).map(toNumber)
    },
    async *all() {
      for await (const doc of whatsappNumberCollection().find(ACTIVE)) yield toNumber(doc)
    },
  }
}

export function memoryNumberStore(): NumberStore & { rows: Map<string, WhatsappNumber> } {
  const rows = new Map<string, WhatsappNumber>()
  const floors = new Map<string, number>()

  return {
    rows,
    get: async (botId) => structuredClone(rows.get(botId) ?? null),
    async ensure(base) {
      const existing = rows.get(base.botId)

      if (existing) return structuredClone(existing)
      const fresh = { ...blank(base), generation: floors.get(base.botId) ?? 0 }

      rows.set(base.botId, fresh)

      return structuredClone(fresh)
    },
    async update(botId, patch) {
      const existing = rows.get(botId)

      if (!existing) return null
      const next = { ...existing, ...patch, updatedAt: new Date() }

      rows.set(botId, next)

      return structuredClone(next)
    },
    async setChoices(botId, { settings, replyLimits, retentionDays, botReadsHistory }) {
      const existing = rows.get(botId)

      if (!existing) return null
      Object.assign(existing, {
        settings: { ...existing.settings, ...settings },
        ...(replyLimits ? { replyLimits: { ...existing.replyLimits, ...replyLimits } } : {}),
        ...(retentionDays ? { retentionDays } : {}),
        ...(botReadsHistory !== undefined ? { botReadsHistory } : {}),
        policyRev: (existing.policyRev ?? 0) + 1,
        updatedAt: new Date(),
      })

      return structuredClone(existing)
    },
    async updateIf(botId, { states, generation }, patch) {
      const existing = rows.get(botId)

      if (!existing || !states.includes(existing.state) || existing.generation !== generation) {
        return null
      }
      const next = { ...existing, ...patch, updatedAt: new Date() }

      rows.set(botId, next)

      return structuredClone(next)
    },
    async remove(botId, generation) {
      if (rows.get(botId)?.generation !== generation) return false
      floors.set(botId, generation + 1)
      rows.delete(botId)

      return true
    },
    async clearPendingStop(botId, generation) {
      const existing = rows.get(botId)

      if (existing?.pendingStop === generation) existing.pendingStop = null
    },
    live: async () => [...rows.values()].filter((row) => LIVE.includes(row.state)),
    async *all() {
      for (const row of rows.values()) yield structuredClone(row)
    },
  }
}
