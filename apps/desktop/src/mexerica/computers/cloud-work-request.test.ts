import assert from 'node:assert/strict'
import test from 'node:test'

import { projectRequest } from '../projects/contract.ts'

import type { AgentCredentialSelection } from '../../api/agent-types.ts'

const sessionId = 'd0138da5-6214-4c4e-84b9-1cace9d1476d'
const projectId = 'b496249b-1062-46e5-8823-da300dd05b96'
const groupId = '784d8f56-b370-4f5a-be34-7ed8e3f44c97'

test('the cloud send names its destination and carries the project and group without a local path', () => {
  const message = { role: 'user', id: 'message', parts: [{ type: 'text', text: 'New work' }] }
  const credentials = {} as AgentCredentialSelection
  const request = projectRequest('team', {
    kind: 'cloudWorkSend',
    expectedUserId: 'user',
    sessionId,
    locale: 'pt-BR',
    message,
    credentials,
    projectId,
    groupId,
  })

  assert.deepEqual(request, {
    method: 'POST',
    path: '/agent/cloud-work/chat',
    body: {
      id: sessionId,
      teamId: 'team',
      expectedUserId: 'user',
      place: 'cloud',
      sendOnce: true,
      permissionMode: 'auto',
      credentialAccess: credentials,
      messages: [message],
      locale: 'pt-BR',
      clientCapabilities: { serverQueue: true },
      mexericaProjectId: projectId,
      mexericaProjectGroupId: groupId,
    },
  })
})

test('a per-project control identifies a real work and only accepts sleep or resume', () => {
  const control = { kind: 'cloudWorkControl', sessionId, projectId, action: 'sleep' } as const

  assert.equal(
    projectRequest('team', control).path,
    `/teams/team/mexerica-cloud-work/${projectId}/${sessionId}/sleep`,
  )
  assert.throws(
    () => projectRequest('team', { ...control, sessionId: '../work' }),
    /Invalid session id/u,
  )
})
