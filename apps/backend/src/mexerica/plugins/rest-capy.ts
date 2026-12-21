// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { Ambiguous, Mismatch, Rejected } from './adapter'
import { CAPY_END, capyCaptains } from './rest-capy-captains'
import { capyOverview } from './rest-capy-overview'
import {
  capyThread,
  id,
  input,
  mutation,
  parse,
  receipt,
  remoteInput,
  state,
  summary,
  text,
  validate,
} from './rest-shared'

import type { Adapter, Remote, Target } from './adapter'
import type { ApiRequest } from './rest-shared'

function capyRemote(data: unknown, target: Target, expected?: string): Remote {
  const thread = parse(capyThread, data)

  if (thread.projectId !== target.project || (expected && thread.id !== expected))
    throw new Error('Destino divergente.')
  const statuses: Record<string, Remote['status']> = {
    working: 'running',
    waiting: 'waiting',
    idle: 'completed',
    failed: 'failed',
    archived: 'stopped',
  }

  return {
    id: thread.id,
    status: thread.needsYou ? 'waiting' : (statuses[thread.status] ?? 'unknown'),
  }
}

export function createCapy(request: ApiRequest): Adapter {
  const transcript = async (token: string, threadId: string, query: string) =>
    parse(
      z.object({
        items: z.array(z.object({ source: state, text: text.nullish() })).max(200),
        cursor: z.string().max(512).nullable(),
        beforeCursor: z.string().max(512).nullish(),
      }),
      await request('capy', token, `/threads/${threadId}/messages?limit=200${query}`),
    )

  /**
   * The newest reply, read back from the end of the conversation within the same three pages:
   * its text, '' when the conversation holds none or it is out of reach, or null when the
   * service refuses to start from the end, so the caller reads from the start as before.
   */
  async function lastReplyFromEnd(token: string, threadId: string): Promise<string | null> {
    let before = CAPY_END

    for (let page = 0; page < 3; page++) {
      let response

      try {
        response = await transcript(token, threadId, `&before=${before}`)
      } catch (error) {
        if (page === 0 && error instanceof Rejected && error.status === 400) return null
        throw error
      }
      const reply = response.items.findLast((m) => m.source === 'assistant' && m.text)?.text

      if (reply) return reply
      if (!response.beforeCursor) return ''
      before = response.beforeCursor
    }

    // Never present an old reply as the final result.
    return ''
  }
  const capy: Adapter = {
    ...capyOverview(request),
    ...capyCaptains(request),
    validate: (target) => {
      validate(target, 'capy')
    },
    // Capy names a project by its id; people know its short code. A code or exact name that
    // matches exactly one project the key reaches becomes that project's id; two never pick one.
    async resolve(target, token) {
      validate(target, 'capy')
      try {
        await request('capy', token, `/projects/${target.project}`)

        return target
      } catch (error) {
        if (!(error instanceof Rejected) || error.status !== 404) throw error
        const { items } = parse(
          z.object({ items: z.array(z.object({ id, name: z.string(), code: z.string() })) }),
          await request('capy', token, '/projects'),
        )
        const wanted = target.project.toLowerCase()
        const ids = new Set(
          items
            .filter((item) => [item.code, item.name].some((v) => v.toLowerCase() === wanted))
            .map((item) => item.id),
        )

        if (ids.size > 1) throw new Ambiguous('Mais de um projeto corresponde.', 404)
        const [only] = ids

        if (!only) throw error

        return { ...target, project: only }
      }
    },
    async verify(target, token) {
      validate(target, 'capy')
      const project = parse(
        z.object({ id, visibility: z.enum(['org', 'private']) }),
        await request('capy', token, `/projects/${target.project}`),
      )

      if (project.id !== target.project) throw new Error('Projeto divergente.')
      if (target.captain) {
        const captain = parse(
          capyThread.extend({ visibility: z.enum(['org', 'private']) }),
          await request('capy', token, `/captains/${target.captain}`),
        )

        if (captain.id !== target.captain || captain.projectId !== target.project)
          throw new Mismatch('Captain não pertence ao projeto.')

        return `Capy: projeto e Captain acessíveis. Visibilidade herdada do Captain: ${captain.visibility}. Escrita validada no envio.`
      }

      return `Capy: projeto acessível (${project.visibility}). A conversa herda a visibilidade padrão do titular/organização. Escrita validada no envio.`
    },
    async launch(target, token, prompt, requestId) {
      validate(target, 'capy')
      input(prompt, requestId)

      return mutation(async () =>
        capyRemote(
          await request('capy', token, '/threads', 'POST', {
            projectId: target.project,
            message: prompt,
            requestId,
            ...(target.captain ? { captainId: target.captain } : {}),
          }),
          target,
        ),
      )
    },
    async status(target, token, remote, includeResult) {
      validate(target, 'capy')
      remoteInput(remote)
      const result = capyRemote(
        await request('capy', token, `/threads/${remote.id}`),
        target,
        remote.id,
      )

      if (includeResult) {
        // Bounded transcript reads. Do not fetch any messages for status-only callers.
        const fromEnd = await lastReplyFromEnd(token, remote.id)

        if (fromEnd !== null) result.summary = fromEnd ? summary(fromEnd, token) : undefined
        else {
          let cursor: string | null = null

          for (let page = 0; page < 3; page++) {
            const after = cursor ? `&after=${encodeURIComponent(cursor)}` : ''
            const response = await transcript(token, remote.id, after)

            for (const message of response.items)
              if (message.source === 'assistant' && message.text)
                result.summary = summary(message.text, token)
            if (!response.cursor) break
            if (response.cursor === cursor) {
              result.summary = undefined
              break
            }
            cursor = response.cursor
            if (page === 2) result.summary = undefined // Never present an old page as the final result.
          }
        }
      }

      return result
    },
    async followUp(target, token, remote, prompt, requestId) {
      validate(target, 'capy')
      remoteInput(remote)
      input(prompt, requestId)
      await capy.status(target, token, remote, false)

      return mutation(async () => {
        parse(
          receipt,
          await request('capy', token, `/threads/${remote.id}/message`, 'POST', {
            text: prompt,
            clientKey: requestId,
            delivery: 'steer',
          }),
        )

        return { id: remote.id, status: 'running' }
      }, remote)
    },
    async stop(target, token, remote, ours) {
      validate(target, 'capy')
      remoteInput(remote)
      // The spending watch interrupts even when the conversation itself cannot be read.
      if (!ours) await capy.status(target, token, remote, false)

      return mutation(async () => {
        parse(receipt, await request('capy', token, `/threads/${remote.id}/interrupt`, 'POST'))

        return { id: remote.id, status: 'unknown' } // Receipt admits interrupt; polling confirms actual state.
      }, remote)
    },
  }

  return capy
}
