import {
  instructionComparePath,
  parseComparisonItem,
  parseComparisonOffer,
  readInstructionCompareOffer,
} from '../../shared/mexerica/instruction-compare.ts'
import { call } from '../atlas/client.ts'

import type {
  ChooseComparisonRequest,
  ComparisonBotRef,
  ComparisonOffer,
  ComparisonRef,
  StartComparisonRequest,
} from '../../shared/mexerica/instruction-compare.ts'

const TIMEOUT_MS = 10_000

type Send = typeof call<unknown>

const notFound = (error: unknown) => (error as { status?: unknown } | null)?.status === 404

const inTeam = (teamId: string) => `?teamId=${encodeURIComponent(teamId)}`

const post = (send: Send, bot: ComparisonBotRef, rest: string, body: object) =>
  send(
    'POST',
    instructionComparePath(bot, rest),
    { ...body, teamId: bot.teamId },
    { retry: false, timeoutMs: TIMEOUT_MS },
  )

export const listComparisonOffer = async (
  bot: ComparisonBotRef,
  send: Send = call,
): Promise<ComparisonOffer | null> => {
  try {
    return parseComparisonOffer(
      await send('GET', instructionComparePath(bot, inTeam(bot.teamId)), undefined, {
        timeoutMs: TIMEOUT_MS,
      }),
    )
  } catch (error) {
    if (notFound(error)) return null

    throw error
  }
}

export const startComparison = async (
  { id, caseIds, beforeRevision, afterRevision, ...bot }: StartComparisonRequest,
  send: Send = call,
) => parseComparisonItem(await post(send, bot, '', { id, caseIds, beforeRevision, afterRevision }))

export const readComparison = async ({ id, ...bot }: ComparisonRef, send: Send = call) =>
  parseComparisonItem(
    await send(
      'GET',
      instructionComparePath(bot, `/${encodeURIComponent(id)}${inTeam(bot.teamId)}`),
      undefined,
      { timeoutMs: TIMEOUT_MS },
    ),
  )

export const stopComparison = async ({ id, ...bot }: ComparisonRef, send: Send = call) =>
  parseComparisonItem(await post(send, bot, `/${encodeURIComponent(id)}/stop`, {}))

export const resumeComparison = async ({ id, ...bot }: ComparisonRef, send: Send = call) =>
  parseComparisonItem(await post(send, bot, `/${encodeURIComponent(id)}/resume`, {}))

export const chooseComparison = async (
  { id, caseId, choice, ...bot }: ChooseComparisonRequest,
  send: Send = call,
) =>
  parseComparisonItem(
    await post(send, bot, `/${encodeURIComponent(id)}/choices`, { caseId, choice }),
  )

export const instructionCompareChannels = {
  'mexerica:instructionCompareOffered': () =>
    readInstructionCompareOffer((path) => call('GET', path, undefined, { timeoutMs: TIMEOUT_MS })),
  'mexerica:instructionComparisons': (_event: unknown, bot: ComparisonBotRef) =>
    listComparisonOffer(bot),
  'mexerica:startInstructionComparison': (_event: unknown, request: StartComparisonRequest) =>
    startComparison(request),
  'mexerica:instructionComparison': (_event: unknown, request: ComparisonRef) =>
    readComparison(request),
  'mexerica:stopInstructionComparison': (_event: unknown, request: ComparisonRef) =>
    stopComparison(request),
  'mexerica:resumeInstructionComparison': (_event: unknown, request: ComparisonRef) =>
    resumeComparison(request),
  'mexerica:chooseInstructionComparison': (_event: unknown, request: ChooseComparisonRequest) =>
    chooseComparison(request),
}
