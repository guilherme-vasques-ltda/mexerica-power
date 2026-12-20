// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { Rejected } from './adapter'
import {
  cursorAgent,
  cursorRun,
  id,
  input,
  link,
  mutation,
  parse,
  pr,
  remoteInput,
  summary,
  text,
  validate,
} from './rest-shared'

import type { Adapter, Remote } from './adapter'
import type { ApiRequest } from './rest-shared'

const refusedFollowUp =
  'O agente mudou de estado ou não aceitou a instrução. Confira o agente e envie de novo.'

function cursorRemote(
  data: unknown,
  agentId: string,
  token: string,
  result = false,
  expectedRun?: string,
): Remote {
  const run = parse(cursorRun, data)

  if (run.agentId !== agentId || (expectedRun && run.id !== expectedRun))
    throw new Error('Execução divergente.')
  const statuses: Record<string, Remote['status']> = {
    CREATING: 'running',
    RUNNING: 'running',
    WAITING_FOR_BACKGROUND_WORK: 'running',
    FINISHED: 'completed',
    ERROR: 'failed',
    CANCELLED: 'stopped',
    EXPIRED: 'stopped',
  }

  return {
    id: agentId,
    runId: run.id,
    url: `https://cursor.com/agents/${agentId}`,
    status: statuses[run.status] ?? 'unknown',
    ...(result
      ? {
          summary: summary(run.result, token),
          pr: pr(run.git?.branches.find((branch) => branch.prUrl)?.prUrl),
        }
      : {}),
  }
}

export function createCursor(request: ApiRequest): Adapter {
  const cursor: Adapter = {
    validate: (target) => {
      validate(target, 'cursor')
    },
    async verify(target, token) {
      validate(target, 'cursor')
      parse(
        z.object({ apiKeyName: text, createdAt: z.string().datetime() }),
        await request('cursor', token, '/me'),
      )

      return 'Cursor Cloud: credencial válida. O acesso ao repositório será verificado no envio. Nova branch, sem abertura automática de PR.'
    },
    async launch(target, token, prompt, requestId) {
      validate(target, 'cursor')
      input(prompt, requestId)

      return mutation(async () => {
        const response = parse(
          z.object({ agent: cursorAgent, run: cursorRun }),
          await request('cursor', token, '/agents', 'POST', {
            prompt: { text: prompt },
            repos: [
              { url: target.project, ...(target.branch ? { startingRef: target.branch } : {}) },
            ],
            workOnCurrentBranch: false,
            autoCreatePR: false,
          }),
        )

        link(response.agent.url, ['cursor.com', 'grok.com'])

        return cursorRemote(response.run, response.agent.id, token)
      })
    },
    async status(target, token, remote, includeResult) {
      validate(target, 'cursor')
      remoteInput(remote, true)

      return cursorRemote(
        await request('cursor', token, `/agents/${remote.id}/runs/${remote.runId}`),
        remote.id,
        token,
        includeResult,
        remote.runId,
      )
    },
    async followUp(target, token, remote, prompt, requestId) {
      validate(target, 'cursor')
      remoteInput(remote, true)
      input(prompt, requestId)
      const agent = parse(cursorAgent, await request('cursor', token, `/agents/${remote.id}`))

      if (agent.id !== remote.id || (agent.status !== 'IDLE' && agent.status !== 'ACTIVE'))
        throw new Rejected('Agente indisponível para nova instrução; aguarde ficar disponível.')
      const steer = agent.status === 'ACTIVE'

      // Steering reaches whichever run is active, so only the receipt's own run is steered.
      if (steer && agent.latestRunId !== remote.runId)
        throw new Rejected('O agente está em outra execução. Confira o agente e envie de novo.')

      return mutation(
        async () => {
          const path = `/agents/${remote.id}/runs`
          const body = { prompt: { text: prompt } }

          try {
            if (steer) {
              const response = parse(
                z.object({ delivery: z.enum(['steered', 'queued']), runId: id.optional() }),
                await request('cursor', token, path, 'POST', { ...body, delivery: 'steer' }),
              )

              if (response.delivery !== 'steered' || !response.runId)
                return { id: remote.id, status: 'unknown' }

              return { id: remote.id, runId: response.runId, status: 'running' }
            }
            const response = parse(
              z.object({ run: cursorRun }),
              await request('cursor', token, path, 'POST', body),
            )

            return cursorRemote(response.run, remote.id, token)
          } catch (error) {
            if (error instanceof Rejected && (error.status === 409 || error.status === 422))
              throw new Rejected(refusedFollowUp, error.status)
            throw error
          }
        },
        { id: remote.id, status: 'unknown' },
      ) // Unknown new run must not masquerade as the previous run.
    },
    async stop(target, token, remote) {
      validate(target, 'cursor')
      remoteInput(remote, true)

      return mutation(async () => {
        const response = parse(
          z.object({ id }),
          await request(
            'cursor',
            token,
            `/agents/${remote.id}/runs/${remote.runId}/cancel`,
            'POST',
          ),
        )

        if (response.id !== remote.runId) throw new Error('Execução divergente.')

        return { id: remote.id, runId: remote.runId, status: 'stopped' }
      }, remote)
    },
  }

  return cursor
}
