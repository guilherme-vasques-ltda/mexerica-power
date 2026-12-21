import { randomUUID } from 'node:crypto'

import { record } from '../../shared/mexerica/json-shape.ts'
import { stillCurrent } from '../account-request.ts'
import { agentAccount, callJson } from '../agent/http.ts'
import {
  checkAccount,
  createLocalMetaPdfConnection,
  MetaPdfError,
  metaPdfError,
} from '../main/mexerica/engine/meta-pdf/connection.ts'
import { createMetaPdfProbe } from '../main/mexerica/engine/meta-pdf/probe.ts'
import { metaPdfMaximum } from '../main/mexerica/engine/meta-pdf/profile.ts'
import { createMetaPdfService } from '../main/mexerica/engine/meta-pdf/request.ts'
import { onPageGone } from '../page-owner.ts'

import { engineWindow } from './app-window.ts'
import {
  confirmMetaPdfConnection,
  confirmMetaPdfSend,
  confirmMetaPdfTest,
} from './meta-pdf-dialogs.ts'
import { pickMetaPdf } from './meta-pdf-local.ts'

import type { MetaPdfConnectionView, MetaPdfReply } from '../../shared/mexerica/meta-pdf.ts'
import type { MetaPdfContext } from '../main/mexerica/engine/meta-pdf/request.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

const connection = createLocalMetaPdfConnection()
const proof = createMetaPdfProbe({ connection, transport: fetch })
const service = createMetaPdfService({ connection, access: proof.access, transport: fetch })
const pages = new WeakMap<WebContents, { id: string; signal: AbortSignal }>()
const busy = new WeakSet<WebContents>()

function page(sender: WebContents) {
  const previous = pages.get(sender)

  if (previous) return previous
  const controller = new AbortController()
  const current = { id: randomUUID(), signal: controller.signal }

  pages.set(sender, current)
  onPageGone(sender, () => {
    pages.delete(sender)
    controller.abort()
  })

  return current
}

async function accountContext(event: IpcMainInvokeEvent, teamId: unknown): Promise<MetaPdfContext> {
  if (!engineWindow(event) || typeof teamId !== 'string' || !/^[a-f0-9]{24}$/u.test(teamId))
    throw metaPdfError('unavailable')
  const owner = page(event.sender)
  const account = await agentAccount()
  const { api: server, userId } = account

  if (!userId) throw metaPdfError('unavailable')
  const signal = AbortSignal.any([owner.signal, account.signal])
  const check = () => {
    signal.throwIfAborted()
    stillCurrent(account)
    if (event.sender.isDestroyed() || !engineWindow(event)) throw metaPdfError('unavailable')
  }

  return {
    server,
    userId,
    teamId,
    conversationId: owner.id,
    sessionEpoch: `${owner.id}:${String(account.epoch)}`,
    turnId: owner.id,
    signal,
    check,
    async authorize() {
      check()
      const team = record(
        await callJson<unknown>('GET', `/teams/${teamId}`, undefined, 5000, account),
      )

      check()
      if (
        team?.id !== teamId ||
        !['ADMINISTRATOR', 'EDITOR', 'VIEWER'].some((role) => role === team.role)
      )
        throw metaPdfError('unavailable')
    },
  }
}

const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9-]{36}$/u.test(v)
const budget = () => metaPdfMaximum(Date.now())

async function reply<T>(action: () => Promise<T>): Promise<MetaPdfReply<T>> {
  try {
    return { ok: true, value: await action() }
  } catch (error) {
    return { ok: false, issue: error instanceof MetaPdfError ? error.code : 'unavailable' }
  }
}

async function modal<T>(sender: WebContents, action: () => Promise<T>) {
  if (busy.has(sender)) throw metaPdfError('unavailable')
  busy.add(sender)
  try {
    return await action()
  } finally {
    busy.delete(sender)
  }
}

export const metaPdfChannels = {
  'mexerica:metaPdfConnection': async (
    event: IpcMainInvokeEvent,
    teamId: unknown,
  ): Promise<MetaPdfConnectionView> => {
    const result = await reply(async () => {
      const context = await accountContext(event, teamId)

      await context.authorize()

      return connection.read(context)
    })

    return result.ok ? result.value : { status: 'unavailable' }
  },
  'mexerica:metaPdfConnect': (event: IpcMainInvokeEvent, value: unknown) =>
    reply(async () => {
      const input = record(value)

      if (typeof input?.key !== 'string' || typeof input.payerLabel !== 'string')
        throw metaPdfError('unavailable')
      const context = await accountContext(event, input.teamId)
      const { key, payerLabel } = input

      await context.authorize()

      return modal(event.sender, () =>
        connection.connect(context, { key, payerLabel }, async (label, signal) => {
          const accepted = await confirmMetaPdfConnection(event.sender, label, signal)

          if (accepted) await context.authorize()

          return accepted
        }),
      )
    }),
  'mexerica:metaPdfRevoke': (event: IpcMainInvokeEvent, value: unknown) =>
    reply(async () => {
      const input = record(value)

      if (!uuid(input?.revision)) throw metaPdfError('unavailable')
      const context = await accountContext(event, input.teamId)

      await context.authorize()
      await connection.revoke(context, input.revision)

      return null
    }),
  'mexerica:metaPdfTest': (event: IpcMainInvokeEvent, teamId: unknown) =>
    reply(async () => {
      const context = await accountContext(event, teamId)

      return modal(event.sender, () =>
        proof.test(context, (charge, signal) => confirmMetaPdfTest(event.sender, charge, signal)),
      )
    }),
  'mexerica:metaPdfAvailable': async (event: IpcMainInvokeEvent, teamId: unknown) => {
    const result = await reply(async () =>
      service.available(await accountContext(event, teamId), budget()),
    )

    return result.ok ? result.value : null
  },
  'mexerica:metaPdfPreview': (event: IpcMainInvokeEvent, value: unknown) =>
    reply(async () => {
      const input = record(value)

      if (
        typeof input?.question !== 'string' ||
        !input.question.trim() ||
        input.question.length > 4000
      )
        throw metaPdfError('invalid_media')
      const { question } = input
      const context = await accountContext(event, input.teamId)
      const capUsdMicros = budget()

      return modal(event.sender, async () => {
        if (!(await service.available(context, capUsdMicros))) throw metaPdfError('unavailable')
        const file = await pickMetaPdf(event.sender, context)

        return service.preview(context, { file, question, capUsdMicros })
      })
    }),
  'mexerica:metaPdfRun': (event: IpcMainInvokeEvent, value: unknown) =>
    reply(async () => {
      const input = record(value)

      if (!uuid(input?.approvalId)) throw metaPdfError('consent_required')
      const { approvalId } = input
      const context = await accountContext(event, input.teamId)

      return modal(event.sender, () =>
        service.run(context, approvalId, (offer, signal) =>
          confirmMetaPdfSend(event.sender, offer, signal),
        ),
      )
    }),
  'mexerica:metaPdfDiscard': (event: IpcMainInvokeEvent, value: unknown) =>
    reply(async () => {
      const input = record(value)

      if (!uuid(input?.approvalId)) throw metaPdfError('consent_required')
      const context = await accountContext(event, input.teamId)

      checkAccount(context)
      service.discard(context, input.approvalId)

      return null
    }),
}
