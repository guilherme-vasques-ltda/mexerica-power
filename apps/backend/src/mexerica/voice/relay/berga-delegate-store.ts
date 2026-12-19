import { voicePreferenceCollection } from '../speech-voices'

import { BERGA_DRIVE_VERSION } from './berga-drive'

/**
 * The one request that waits for a call's yes (berga-delegate-voice.ts), kept with the permission
 * of that call, in the database: the Berga's turn and the call may run on different servers, and
 * both have to see the same request, the same answer and the same count.
 *
 * Every step is one write that only succeeds while the permission is still that call's, in force,
 * in that team and for that Bot. So a request is asked once, answered once and used once, whichever
 * server does each; and the permission being taken back, given again or ending with its call
 * removes what waited with it. Nothing here is kept beyond the permission itself.
 */

export type DelegateWait = {
  waitId: string
  /** The conversation that asked: the Berga's own, which the call is with. */
  sessionId: string
  botId: string
  prompt: string
  /** What the call reads, made by the server. */
  title: string
  /** When it stops waiting. */
  until: Date
  /** What the call heard, once it heard it. */
  answer?: boolean
}

type Call = { id: string; teamId: string }

export type DelegateStore = {
  /** Starts waiting: only when nothing else waits and the call has not confirmed `max` yet. */
  ask(userId: string, call: Call, wait: DelegateWait, max: number, now: Date): Promise<boolean>
  /** What waits for that call now, answered or not. */
  read(userId: string, callId: string, now: Date): Promise<DelegateWait | null>
  /** The call's answer, kept once: a second answer, or one after its time, is not kept. */
  answer(userId: string, callId: string, waitId: string, yes: boolean, now: Date): Promise<boolean>
  /** Uses a yes, once, and counts it: only while the permission still holds for that Bot. */
  use(
    userId: string,
    call: Call,
    wait: { waitId: string; botId: string },
    max: number,
    now: Date,
  ): Promise<boolean>
  /** Stops waiting, whatever was answered. */
  drop(userId: string, waitId: string): Promise<void>
}

const held = (userId: string, call: Call, botId: string, max: number, now: Date) => ({
  _id: userId,
  'bergaDrive.version': BERGA_DRIVE_VERSION,
  'bergaDrive.callId': call.id,
  'bergaDrive.teamId': call.teamId,
  'bergaDrive.bots': botId,
  'bergaDrive.expiresAt': { $gt: now },
  'bergaDrive.confirmed': { $not: { $gte: max } },
})

export function mongoDelegateStore(): DelegateStore {
  const docs = voicePreferenceCollection

  return {
    ask: async (userId, call, wait, max, now) =>
      (
        await docs().updateOne(
          {
            ...held(userId, call, wait.botId, max, now),
            'bergaDrive.waiting.until': { $not: { $gt: now } },
          },
          { $set: { 'bergaDrive.waiting': wait } },
        )
      ).modifiedCount === 1,
    read: async (userId, callId, now) =>
      (
        await docs().findOne(
          { _id: userId, 'bergaDrive.callId': callId, 'bergaDrive.waiting.until': { $gt: now } },
          { projection: { 'bergaDrive.waiting': 1 } },
        )
      )?.bergaDrive?.waiting ?? null,
    answer: async (userId, callId, waitId, yes, now) =>
      (
        await docs().updateOne(
          {
            _id: userId,
            'bergaDrive.callId': callId,
            'bergaDrive.waiting.waitId': waitId,
            'bergaDrive.waiting.until': { $gt: now },
            'bergaDrive.waiting.answer': { $exists: false },
          },
          { $set: { 'bergaDrive.waiting.answer': yes } },
        )
      ).modifiedCount === 1,
    use: async (userId, call, wait, max, now) =>
      (
        await docs().updateOne(
          {
            ...held(userId, call, wait.botId, max, now),
            'bergaDrive.waiting.waitId': wait.waitId,
            'bergaDrive.waiting.answer': true,
          },
          { $unset: { 'bergaDrive.waiting': '' }, $inc: { 'bergaDrive.confirmed': 1 } },
        )
      ).modifiedCount === 1,
    drop: async (userId, waitId) => {
      await docs().updateOne(
        { _id: userId, 'bergaDrive.waiting.waitId': waitId },
        { $unset: { 'bergaDrive.waiting': '' } },
      )
    },
  }
}
