import { db } from '@/lib/db'

import type { WhatsappSettings } from './settings'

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
  risk: { version: number; acceptedAt: Date } | null
  /** Grows with every pairing and every disconnect; bridge events carry the one they belong to. */
  generation: number
  updatedAt: Date
}

export type NumberStore = {
  get(botId: string): Promise<WhatsappNumber | null>
  /** Creates the record on first use, keeping what exists. */
  ensure(base: Pick<WhatsappNumber, 'botId' | 'teamId' | 'ownerId'>): Promise<WhatsappNumber>
  update(
    botId: string,
    patch: Partial<Omit<WhatsappNumber, 'botId' | 'teamId' | 'ownerId'>>,
  ): Promise<WhatsappNumber | null>
  /** Updates only while the number is in one of `states` and this generation; else null. */
  updateIf(
    botId: string,
    where: { states: readonly NumberState[]; generation: number },
    patch: Partial<Omit<WhatsappNumber, 'botId' | 'teamId' | 'ownerId'>>,
  ): Promise<WhatsappNumber | null>
  /** Deletes the record but keeps its next generation, so a restored bot never reuses one. */
  remove(botId: string): Promise<void>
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

type NumberDoc = Omit<WhatsappNumber, 'botId'> & { _id: string }

const toNumber = ({ _id, ...rest }: NumberDoc): WhatsappNumber => ({
  botId: _id,
  ...rest,
  generation: rest.generation ?? 0,
})

export const whatsappNumberCollection = () =>
  db().collection<NumberDoc>('mexerica_whatsapp_numbers')

export const whatsappGenerationCollection = () =>
  db().collection<{ _id: string; generation: number }>('mexerica_whatsapp_generations')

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
      const doc = await whatsappNumberCollection().findOne({ _id: botId })

      return doc ? toNumber(doc) : null
    },
    async ensure(base) {
      await ready()
      const floor = await whatsappGenerationCollection().findOne({ _id: base.botId })
      const { botId, ...fresh } = { ...blank(base), generation: floor?.generation ?? 0 }
      const doc = await whatsappNumberCollection().findOneAndUpdate(
        { _id: botId },
        { $setOnInsert: fresh },
        { upsert: true, returnDocument: 'after' },
      )

      return toNumber(doc ?? { _id: botId, ...fresh })
    },
    async update(botId, patch) {
      const doc = await whatsappNumberCollection().findOneAndUpdate(
        { _id: botId },
        { $set: { ...patch, updatedAt: new Date() } },
        { returnDocument: 'after' },
      )

      return doc ? toNumber(doc) : null
    },
    async updateIf(botId, { states, generation }, patch) {
      const doc = await whatsappNumberCollection().findOneAndUpdate(
        {
          _id: botId,
          state: { $in: [...states] },
          ...(generation === 0
            ? { $or: [{ generation: 0 }, { generation: { $exists: false } }] }
            : { generation }),
        },
        { $set: { ...patch, updatedAt: new Date() } },
        { returnDocument: 'after' },
      )

      return doc ? toNumber(doc) : null
    },
    async remove(botId) {
      const doc = await whatsappNumberCollection().findOne({ _id: botId })

      if (!doc) return
      await whatsappGenerationCollection().updateOne(
        { _id: botId },
        { $max: { generation: (doc.generation ?? 0) + 1 } },
        { upsert: true },
      )
      await whatsappNumberCollection().deleteOne({ _id: botId })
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
      for await (const doc of whatsappNumberCollection().find({})) yield toNumber(doc)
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
    async updateIf(botId, { states, generation }, patch) {
      const existing = rows.get(botId)

      if (!existing || !states.includes(existing.state) || existing.generation !== generation) {
        return null
      }
      const next = { ...existing, ...patch, updatedAt: new Date() }

      rows.set(botId, next)

      return structuredClone(next)
    },
    async remove(botId) {
      const existing = rows.get(botId)

      if (existing) floors.set(botId, Math.max(floors.get(botId) ?? 0, existing.generation + 1))
      rows.delete(botId)
    },
    live: async () => [...rows.values()].filter((row) => LIVE.includes(row.state)),
    async *all() {
      for (const row of rows.values()) yield structuredClone(row)
    },
  }
}
