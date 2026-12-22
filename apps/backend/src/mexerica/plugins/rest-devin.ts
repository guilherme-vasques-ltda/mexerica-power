// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { Rejected } from './adapter'
import {
  devinSession,
  id,
  input,
  link,
  mutation,
  parse,
  pr,
  remoteInput,
  summary,
  validate,
} from './rest-shared'

import type { Adapter, Remote, Target } from './adapter'
import type { ApiRequest } from './rest-shared'

function devinRemote(
  data: unknown,
  target: Target,
  token: string,
  result = false,
  expected?: string,
): Remote {
  const session = parse(devinSession, data)

  if (
    session.org_id !== String(target.organization) ||
    (expected && session.session_id !== expected)
  )
    throw new Error('Destino divergente.')
  const statuses: Record<string, Remote['status']> = {
    new: 'running',
    claimed: 'running',
    running: 'running',
    resuming: 'running',
    suspended: 'waiting',
    exit: 'stopped',
    error: 'failed',
  }
  let status = statuses[session.status] ?? 'unknown'

  if (session.status === 'running') {
    if (session.status_detail === 'finished') status = 'completed'
    if (['waiting_for_user', 'waiting_for_approval'].includes(session.status_detail ?? ''))
      status = 'waiting'
  }
  // Archived and asleep is a stop the person can undo with a new instruction. Archived but
  // still running has not stopped yet, so the next read decides.
  if (session.status === 'suspended' && session.is_archived) status = 'stopped'

  return {
    id: session.session_id,
    url: link(session.url, ['app.devin.ai']),
    status,
    ...(result
      ? {
          summary: summary(session.structured_output?.summary, token),
          pr: pr(session.pull_requests?.[0]?.pr_url),
        }
      : {}),
  }
}

function sessionId(value: string): string {
  return value.startsWith('devin-') ? value : `devin-${value}`
}

export function createDevin(request: ApiRequest): Adapter {
  const devin: Adapter = {
    validate: (target) => {
      validate(target, 'devin')
    },
    async verify(target, token) {
      validate(target, 'devin')
      const self = parse(
        z.object({
          principal_type: z.enum(['pat_user', 'service_user']),
          org_id: id.nullish(),
          devin_sessions_org_id: id.nullish(),
        }),
        await request('devin', token, '/self', 'GET', undefined, target.organization),
      )
      const org = self.principal_type === 'pat_user' ? self.devin_sessions_org_id : self.org_id

      if (org && org !== target.organization)
        throw new Rejected('Credencial não corresponde à organização selecionada.')
      if (self.principal_type === 'pat_user' && !org)
        throw new Rejected('Sem acesso a sessões Devin nesta organização.')

      return 'Devin: credencial válida. Acesso ao repositório e permissão de escrita serão verificados no envio; não foi consultado o histórico da organização.'
    },
    async launch(target, token, prompt, requestId) {
      validate(target, 'devin')
      input(prompt, requestId)

      return mutation(async () =>
        devinRemote(
          await request('devin', token, `/organizations/${target.organization}/sessions`, 'POST', {
            prompt,
            repos: [target.project],
            bypass_approval: false,
            ...(target.acuLimit === undefined ? {} : { max_acu_limit: target.acuLimit }),
          }),
          target,
          token,
        ),
      )
    },
    async status(target, token, remote, includeResult) {
      validate(target, 'devin')
      remoteInput(remote)

      return devinRemote(
        await request(
          'devin',
          token,
          `/organizations/${target.organization}/sessions/${sessionId(remote.id)}`,
        ),
        target,
        token,
        includeResult,
        remote.id,
      )
    },
    async followUp(target, token, remote, prompt, requestId) {
      validate(target, 'devin')
      remoteInput(remote)
      input(prompt, requestId)

      const path = `/organizations/${target.organization}/sessions/${sessionId(remote.id)}`

      return mutation(async () => {
        const data = await request('devin', token, `${path}/messages`, 'POST', { message: prompt })
        const sent = devinRemote(data, target, token, false, remote.id)

        // The message already woke an archived session: only its place in the list is left to
        // restore, so a refusal here never turns a delivered message into a failed one.
        if (parse(devinSession, data).is_archived)
          await request('devin', token, `${path}/unarchive`, 'POST').catch(() => {})

        return sent
      }, remote)
    },
    // Archiving puts the session to sleep and keeps it resumable; DELETE would end it for good.
    async stop(target, token, remote) {
      validate(target, 'devin')
      remoteInput(remote)

      return mutation(
        async () =>
          devinRemote(
            await request(
              'devin',
              token,
              `/organizations/${target.organization}/sessions/${sessionId(remote.id)}/archive`,
              'POST',
            ),
            target,
            token,
            false,
            remote.id,
          ),
        remote,
      )
    },
  }

  return devin
}
