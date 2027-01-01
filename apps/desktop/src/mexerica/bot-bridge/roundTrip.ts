// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBridgeId } from '../../../shared/mexerica/bot-bridge.ts'
import { accountLeft, accountScoped, showsUser } from '../../app/accountStorage.ts'
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

import { conversationCheckIn, isDate } from './connectionState.ts'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { BridgeReceipt } from '../../../shared/mexerica/bot-bridge-receipts'

export type RoundTripStep = { kind: 'notice' | 'visit' | 'pickup' | 'reply'; at?: string }

/**
 * What the server proved about one question, by that question's own receipt. A visit counts only
 * after the question was sent, and it is neither a pickup nor a reply.
 */
export function roundTripSteps(
  link: BridgeLink,
  channel: string,
  receipt: BridgeReceipt | undefined,
): RoundTripStep[] {
  const checkIn = conversationCheckIn(link, channel)
  const visited =
    isDate(checkIn) && isDate(receipt?.createdAt) && checkIn >= receipt.createdAt
      ? checkIn
      : receipt?.fetchedAt
  const step = (kind: RoundTripStep['kind'], at: unknown): RoundTripStep => ({
    kind,
    ...(isDate(at) && { at }),
  })

  return [
    ...(receipt?.noticeAcceptedAt || (link.bell?.configured && link.bell.on)
      ? [step('notice', receipt?.noticeAcceptedAt)]
      : []),
    step('visit', visited),
    step('pickup', receipt?.fetchedAt),
    step('reply', receipt?.state === 'answered' ? receipt.answeredAt : undefined),
  ]
}

function storageKey(teamId: string, userId: string, linkId: string) {
  if (!teamId || !userId || accountLeft() || !showsUser(userId)) return undefined

  return accountScoped(`mexerica.bridgeTest.${JSON.stringify([teamId, userId, linkId])}`)
}

/** The last sample question sent through a connection, and the made-up answer it asks for. */
export type SentTest = { requestId: string; expected: string }

export function readSentTest(teamId: string, userId: string, linkId: string): SentTest | undefined {
  const key = storageKey(teamId, userId, linkId)

  try {
    const saved = JSON.parse((key && readLocalStorage(key)) || 'null') as Partial<SentTest> | null

    return isBridgeId(saved?.requestId) && typeof saved.expected === 'string'
      ? { requestId: saved.requestId, expected: saved.expected }
      : undefined
  } catch {
    return undefined
  }
}

export function keepSentTest(teamId: string, userId: string, linkId: string, sent: SentTest) {
  const key = storageKey(teamId, userId, linkId)

  if (key) writeLocalStorage(key, JSON.stringify(sent))
}

const words = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()

/** Whether the reply carries the expected answer; punctuation, case and a short lead do not matter. */
export const isExpected = (reply: string, expected: string) =>
  ` ${words(reply)} `.includes(` ${words(expected)} `)
