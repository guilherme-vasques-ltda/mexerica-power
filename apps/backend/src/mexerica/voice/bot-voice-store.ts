import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { areaConflict, legacyArea } from './bot-voice-areas'
import { accountDeletionRequested } from './key-store'
import { reserveView } from './voice-reserve'

import type { BotVoice } from './bot-voice'
import type { AreaEntry, AreaValues, AreaView, SavedArea, SpeakingArea } from './bot-voice-areas'
import type { ReserveEntry, ReserveOffer, ReserveView } from './voice-reserve'
import type { OwnedBot } from '@/mexerica/bot-storage/access'

export type BotVoiceProfile = {
  choice?: BotVoice
  legacyRevision?: string
  updatedAt: Date
  readAloud?: AreaEntry<'readAloud'> & { reserve?: ReadReserve }
  live?: AreaEntry<'live'>
}

type ReadReserve = {
  entry: ReserveEntry<'readAloud'>
  dormant?: true
  legacyRevision?: string
}

type ReserveWrite = {
  choice?: ReserveEntry<'readAloud'> | null
  offer: ReserveOffer | undefined
}

type BotVoiceDoc = BotVoiceProfile & {
  /** The Bot's session id. */
  _id: string
  teamId: string
  /** The Bot's maker, whose account the choice goes with. */
  userId: string
}

export type BotVoiceStore = {
  /** The saved choices of these Bots, by Bot; a Bot with none is left out. */
  saved(botIds: string[], owners?: OwnedBot[]): Promise<Map<string, unknown>>
  save(bot: OwnedBot, choice: BotVoice): Promise<void>
  profile(bot: OwnedBot): Promise<BotVoiceProfile | null>
  saveArea<A extends SpeakingArea>(
    bot: OwnedBot,
    area: A,
    value: AreaValues[A] | null | undefined,
    ifRevision: string,
    reserve?: ReserveWrite,
  ): Promise<
    SavedArea<A> & {
      view: AreaView<A> & { reserve?: ReserveView<'readAloud'> | null }
      beforeReserve?: ReserveView<'readAloud'> | null
    }
  >
}

const legacyRevision = (profile: BotVoiceProfile | null) =>
  profile?.legacyRevision ?? (profile?.choice ? String(profile.updatedAt.getTime()) : '0')

export const voiceAreaEntry = <A extends SpeakingArea>(profile: BotVoiceProfile | null, area: A) =>
  profile?.[area] as AreaEntry<A> | undefined

export function viewVoiceArea<A extends SpeakingArea>(
  profile: BotVoiceProfile | null,
  area: A,
): AreaView<A> {
  const entry = voiceAreaEntry(profile, area)
  const inherited = entry?.value == null

  return {
    value: entry?.value ?? legacyArea(area, profile?.choice),
    revision: inherited ? `${entry?.revision ?? '0'}:${legacyRevision(profile)}` : entry.revision,
    inherited,
  }
}

export function botReadReserve(profile: BotVoiceProfile | null, offer: ReserveOffer | undefined) {
  const saved = profile?.readAloud?.reserve
  const current = viewVoiceArea(profile, 'readAloud')
  const { choice, enabled } = current.value

  return reserveView(
    'readAloud',
    saved?.entry,
    offer,
    Boolean(
      saved &&
      enabled &&
      !saved.dormant &&
      (!current.inherited || saved.legacyRevision === legacyRevision(profile)) &&
      choice?.provider === saved.entry.primaryProvider,
    ),
  )
}

export function nextVoiceArea<A extends SpeakingArea>(
  profile: BotVoiceProfile | null,
  area: A,
  value: AreaValues[A] | null | undefined,
  revision: string,
  change?: ReserveWrite,
) {
  const chosen = value === undefined ? (voiceAreaEntry(profile, area)?.value ?? null) : value
  const entry = { value: chosen, revision }

  if (area !== 'readAloud' || change?.choice === null) return entry
  const saved = profile?.readAloud?.reserve
  const reserve: ReadReserve | undefined = change?.choice
    ? {
        entry: change.choice,
        ...(chosen === null ? { legacyRevision: legacyRevision(profile) } : {}),
      }
    : saved

  if (!reserve) return entry
  const prior = viewVoiceArea(profile, area)
  const changed = !isDeepStrictEqual(prior.value, chosen ?? legacyArea(area, profile?.choice))
  const originChanged = prior.inherited !== (chosen === null)

  return {
    ...entry,
    reserve:
      !change?.choice && (changed || originChanged)
        ? { ...reserve, dormant: true as const }
        : reserve,
  }
}

export function savedVoiceArea<A extends SpeakingArea>(
  current: BotVoiceProfile | null,
  next: BotVoiceProfile,
  area: A,
  reserve?: ReserveWrite,
) {
  const view = viewVoiceArea(next, area)
  const before = voiceAreaEntry(current, area)?.value ?? null

  return reserve && area === 'readAloud'
    ? {
        view: { ...view, reserve: botReadReserve(next, reserve.offer) },
        before,
        beforeReserve: botReadReserve(current, reserve.offer),
      }
    : { view, before }
}

/** How each Bot speaks, in a collection of Mexerica's own, apart from the Bot's own record. */
export const botVoiceCollection = () => db().collection<BotVoiceDoc>('mexerica_bot_voice')

export const eraseAccountBotVoices = (userId: string) => botVoiceCollection().deleteMany({ userId })

/**
 * A choice saved while its maker's account deletion is asked for never outlives it: the request is
 * checked after the write, so a save that lands after the last cleanup removes itself.
 */
export function mongoBotVoiceStore(deletionRequested = accountDeletionRequested): BotVoiceStore {
  const scope = ({ botId, teamId, userId }: OwnedBot) => ({ _id: botId, teamId, userId })
  const profile = (bot: OwnedBot) => botVoiceCollection().findOne(scope(bot))
  const afterWrite = async (userId: string) => {
    if (!(await deletionRequested(userId))) return
    await eraseAccountBotVoices(userId)
    throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
  }

  return {
    async saved(botIds, owners) {
      const byId = owners && new Map(owners.map((bot) => [bot.botId, bot]))
      const docs = await botVoiceCollection()
        .find({ _id: { $in: botIds } }, { projection: { choice: 1, userId: 1, teamId: 1 } })
        .toArray()

      return new Map(
        docs.flatMap((doc) => {
          const bot = byId?.get(doc._id)

          return doc.choice && (!byId || (bot?.userId === doc.userId && bot.teamId === doc.teamId))
            ? [[doc._id, doc.choice] as const]
            : []
        }),
      )
    },
    async save({ botId, teamId, userId }, choice) {
      const unchanged = { $and: [{ $eq: ['$userId', userId] }, { $eq: ['$teamId', teamId] }] }

      await botVoiceCollection().updateOne(
        { _id: botId },
        [
          {
            $set: {
              teamId,
              userId,
              choice: { $literal: choice },
              updatedAt: '$$NOW',
              legacyRevision: randomUUID(),
              readAloud: { $cond: [unchanged, '$readAloud', '$$REMOVE'] },
              live: { $cond: [unchanged, '$live', '$$REMOVE'] },
            },
          },
        ],
        { upsert: true },
      )
      await afterWrite(userId)
    },
    profile,
    async saveArea(bot, area, value, ifRevision, reserve) {
      const owned = scope(bot)
      const collection = botVoiceCollection()
      const row = await collection.findOne({ _id: owned._id })
      const current = row?.userId === bot.userId && row.teamId === bot.teamId ? row : null
      const view = viewVoiceArea(current, area)

      if (view.revision !== ifRevision) throw areaConflict()
      const entry = voiceAreaEntry(current, area)
      const nextEntry = nextVoiceArea(current, area, value, randomUUID(), reserve)
      const options = { returnDocument: 'after' as const }

      if (row && !current) {
        const next = await collection.findOneAndReplace(
          { _id: owned._id, teamId: row.teamId, userId: row.userId },
          { ...owned, updatedAt: new Date(), [area]: nextEntry },
          options,
        )

        if (!next) throw areaConflict()
        await afterWrite(bot.userId)

        return savedVoiceArea(current, next, area, reserve)
      }
      const path = `${area}.revision`
      const filter = {
        ...owned,
        [path]: entry?.revision ?? { $exists: false },
        ...(view.inherited
          ? {
              legacyRevision: current?.legacyRevision ?? { $exists: false },
              ...(current?.choice && !current.legacyRevision
                ? { updatedAt: current.updatedAt }
                : {}),
              ...(!current?.choice ? { choice: { $exists: false } } : {}),
            }
          : {}),
      }
      const update = {
        $set: { [area]: nextEntry },
        $setOnInsert: { ...owned, updatedAt: new Date() },
      }
      const next = await collection
        .findOneAndUpdate(filter, update, { ...options, upsert: current === null })
        .catch((error: unknown) => {
          if (!(error instanceof MongoServerError) || error.code !== 11000) throw error

          return collection.findOneAndUpdate(filter, update, options)
        })

      if (!next) throw areaConflict()
      await afterWrite(bot.userId)

      return savedVoiceArea(current, next, area, reserve)
    },
  }
}
