// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'
import { readDeviceIdentity } from '../main/device-identity.ts'
import { readPostDrafts } from '../mexerica/live-reply/read-drafts.ts'

import { agentAccount } from './http.ts'
import { broadcast } from './notify.ts'
import { abortableSleep } from './stream-errors.ts'

type RunEndArgs = { sessionId: string; teamId: string; streamId: string; postDrafts?: boolean }

const waits = new Map<string, AbortController>()

/**
 * Resolves once the turn streaming as `streamId` ends. It attaches read-only past the frames
 * already sent, so it reads nothing but what is still to come, and detaching never stops the
 * turn. It also resolves when nothing runs there, or the backend can't be reached. With
 * `postDrafts`, the post the Bot is writing arrives on the same stream and goes to every window
 * as `agent:postDraft`.
 */
export async function waitForRunEnd(args: RunEndArgs): Promise<void> {
  waits.get(args.streamId)?.abort()
  const ac = new AbortController()

  waits.set(args.streamId, ac)
  let ended = false

  try {
    // A stream cut half way is taken up again; the server sends the whole draft once more.
    for (let tries = 0; !ended && tries < 4; tries += 1) {
      if (tries > 0) await abortableSleep(500 * tries, ac.signal)
      const res = await attach(args, ac)

      if (!res.ok || !res.body) return
      ended = await readPostDrafts(res.body, args.streamId, (event) =>
        broadcast('agent:postDraft', event),
      )
    }
  } catch {
    // Stopped, signed out or unreachable: the caller lists again either way.
  } finally {
    if (waits.get(args.streamId) === ac) {
      waits.delete(args.streamId)
      broadcast('agent:postDraft', { type: 'stream-over', streamId: args.streamId, ended })
    }
  }
}

async function attach(args: RunEndArgs, ac: AbortController): Promise<Response> {
  const account = await agentAccount()

  account.signal.addEventListener('abort', () => ac.abort(), { once: true, signal: ac.signal })

  return fetch(`${account.api}/agent/chat`, {
    method: 'POST',
    signal: ac.signal,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${account.token}`,
      accept: 'text/event-stream',
      [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
      'x-mexerica-device-id': readDeviceIdentity().deviceId,
      'x-nuphos-device-id': readDeviceIdentity().deviceId,
    },
    body: JSON.stringify({
      id: args.sessionId,
      teamId: args.teamId,
      streamId: args.streamId,
      messages: [],
      resume: true,
      resumeFrom: Number.MAX_SAFE_INTEGER,
      ...(args.postDrafts ? { postDrafts: true } : {}),
    }),
  })
}

export function stopWaitingForRunEnd(streamId: string): void {
  waits.get(streamId)?.abort()
}
