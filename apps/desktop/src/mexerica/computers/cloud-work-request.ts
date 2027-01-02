import type { CloudWorkOperation } from '../../../shared/mexerica/cloud-work.ts'
import type { ProjectHttpRequest } from '../projects/http-request.ts'

export function cloudWorkRequest(
  teamId: string,
  op: CloudWorkOperation,
  uuid: (value: unknown) => string,
): ProjectHttpRequest {
  const base = `/teams/${encodeURIComponent(teamId)}/mexerica-cloud-work`

  switch (op.kind) {
    case 'cloudWorkStatus':
      return {
        method: 'GET',
        path: op.projectId === undefined ? base : `${base}?projectId=${uuid(op.projectId)}`,
      }
    case 'cloudWorkCreateBase':
      if (typeof op.name !== 'string' || !op.name.trim()) throw new Error('Invalid name')

      return { method: 'POST', path: `${base}/base`, body: { name: op.name.trim() } }
    case 'cloudWorkControl':
      if (op.action !== 'sleep' && op.action !== 'resume') throw new Error('Invalid action')
      if (typeof op.sessionId !== 'string' || !/^[\w-]{1,128}$/u.test(op.sessionId))
        throw new Error('Invalid session id')

      return {
        method: 'POST',
        path: `${base}/${uuid(op.projectId)}/${op.sessionId}/${op.action}`,
      }
    case 'cloudWorkSend':
      return {
        method: 'POST',
        path: '/agent/cloud-work/chat',
        body: {
          id: uuid(op.sessionId),
          expectedUserId: op.expectedUserId,
          teamId,
          place: 'cloud',
          sendOnce: true,
          permissionMode: 'auto',
          credentialAccess: op.credentials,
          messages: [op.message],
          locale: op.locale,
          clientCapabilities: { serverQueue: true },
          ...(op.projectId !== undefined && { mexericaProjectId: uuid(op.projectId) }),
          ...(op.groupId !== undefined && { mexericaProjectGroupId: uuid(op.groupId) }),
        },
      }
  }
}
