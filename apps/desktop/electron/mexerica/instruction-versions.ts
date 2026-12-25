import {
  instructionVersionsPath,
  parseInstructionVersion,
  parseInstructionVersions,
  parseRestoredInstructions,
  readInstructionVersionDeleteOffer,
  readInstructionVersionsOffer,
} from '../../shared/mexerica/instruction-versions.ts'
import { call } from '../atlas/client.ts'

import type {
  BotRef,
  RestoreInstructionsRequest,
} from '../../shared/mexerica/instruction-versions.ts'

const TIMEOUT_MS = 10_000

type Send = typeof call<unknown>

const inTeam = (teamId: string) => `?teamId=${encodeURIComponent(teamId)}`

export const listVersions = async (bot: BotRef, send: Send = call) =>
  parseInstructionVersions(
    await send('GET', instructionVersionsPath(bot, inTeam(bot.teamId)), undefined, {
      timeoutMs: TIMEOUT_MS,
    }),
  )

export const readVersion = async (
  { revision, ...bot }: BotRef & { revision: number },
  send: Send = call,
) =>
  parseInstructionVersion(
    await send(
      'GET',
      instructionVersionsPath(bot, `/${String(revision)}${inTeam(bot.teamId)}`),
      undefined,
      { timeoutMs: TIMEOUT_MS },
    ),
  )

export const restoreVersion = async (
  { revision, expectedRevision, ...bot }: RestoreInstructionsRequest,
  send: Send = call,
) =>
  parseRestoredInstructions(
    await send(
      'POST',
      instructionVersionsPath(bot, `/${String(revision)}/restore`),
      { expectedRevision, teamId: bot.teamId },
      { retry: false, timeoutMs: TIMEOUT_MS },
    ),
  )

export async function deleteVersion(
  { revision, ...bot }: BotRef & { revision: number },
  send: Send = call,
) {
  await send(
    'DELETE',
    instructionVersionsPath(bot, `/${String(revision)}${inTeam(bot.teamId)}`),
    undefined,
    { retry: false, timeoutMs: TIMEOUT_MS },
  )
}

const capabilities = (path: string) => call('GET', path, undefined, { timeoutMs: TIMEOUT_MS })

export const instructionVersionsChannels = {
  'mexerica:instructionVersionsOffered': () => readInstructionVersionsOffer(capabilities),
  'mexerica:instructionVersionDeleteOffered': () => readInstructionVersionDeleteOffer(capabilities),
  'mexerica:instructionVersions': (_event: unknown, bot: BotRef) => listVersions(bot),
  'mexerica:instructionVersion': (_event: unknown, request: BotRef & { revision: number }) =>
    readVersion(request),
  'mexerica:restoreInstructions': (_event: unknown, request: RestoreInstructionsRequest) =>
    restoreVersion(request),
  'mexerica:deleteInstructionVersion': (_event: unknown, request: BotRef & { revision: number }) =>
    deleteVersion(request),
}
