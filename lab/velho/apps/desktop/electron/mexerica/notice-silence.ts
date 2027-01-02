// Reads and changes the person's silence (MEP-1773). The server decides when it ends; the last
// answer is kept on this computer, so without a connection it still holds and still ends.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { app } from 'electron'

import { NOTICE_SILENCE_PATH, readNoticeSilence } from '../../shared/mexerica/notice-silence.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { accountOf } from '../main/account-leave-core.ts'

import { setSilencedUntil } from './notice-gate.ts'

import type { SilencedUntil } from '../../../../packages/notice-rule/src/notice-rule.ts'
import type { NoticeSilence, NoticeSilenceRequest } from '../../shared/mexerica/notice-silence.ts'
import type { SignedIn } from '../account-request.ts'

/** A notice waits this long for the server before the last answer decides. */
const BEFORE_NOTICE_MS = 2_000

const file = () => join(app.getPath('userData'), 'notice-silence.json')

function savedFor(account: SignedIn): SilencedUntil {
  try {
    const saved = JSON.parse(readFileSync(file(), 'utf8')) as { owner?: unknown }
    const silence = saved.owner === accountOf(account) ? readNoticeSilence(saved) : null

    return silence?.supported ? silence.silencedUntil : null
  } catch {
    return null
  }
}

function keep(account: SignedIn, silence: NoticeSilence): NoticeSilence {
  const silencedUntil = silence.supported ? silence.silencedUntil : null

  setSilencedUntil(silencedUntil)
  try {
    writeFileSync(file(), JSON.stringify({ owner: accountOf(account), silencedUntil }))
  } catch {
    // Only the next start without a connection needs the file.
  }

  return silence
}

/** Nothing of the account that left stays on this computer. */
export function forgetNoticeSilence(): void {
  setSilencedUntil(null)
  try {
    rmSync(file(), { force: true })
  } catch {
    // Another account never reads it.
  }
}

export async function noticeSilence(
  request: NoticeSilenceRequest,
  timeoutMs?: number,
): Promise<NoticeSilence> {
  const account = await agentAccount()

  try {
    const { type, ...change } = request
    const answer = await (type === 'set'
      ? callJson('PUT', NOTICE_SILENCE_PATH, change, timeoutMs, account)
      : callJson('GET', NOTICE_SILENCE_PATH, undefined, timeoutMs, account))

    return keep(account, readNoticeSilence(answer))
  } catch (error) {
    if (error instanceof AtlasHttpError && error.status === 404)
      return keep(account, { supported: false })
    setSilencedUntil(savedFor(account))
    throw error
  }
}

/** Asked right before a notice, so a choice made on another device already counts here. */
export async function refreshNoticeSilence(): Promise<void> {
  try {
    await noticeSilence({ type: 'read' }, BEFORE_NOTICE_MS)
  } catch {
    // The last answer for this account decides.
  }
}

export const noticeSilenceChannels = {
  'mexerica:noticeSilence': (_event: unknown, request: NoticeSilenceRequest) =>
    noticeSilence(request),
}
