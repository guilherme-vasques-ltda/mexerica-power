import { api } from '../../api'

import { openSshTab } from './openSshTab'

import type { GcpComputeInstance } from '../../types'
import type { SshTabContext } from './sshTabContext'

export function openGceSsh(
  ctx: SshTabContext,
  params: {
    teamId: string
    projectId: string
    serviceAccountId?: string
    instance: GcpComputeInstance
  },
) {
  const { teamId, projectId, serviceAccountId, instance } = params

  if (!instance.publicIp) {
    ctx.setError('This Compute Engine instance has no external IP.')

    return
  }

  openSshTab(
    ctx,
    { scope: { kind: 'gcp-project', teamId, projectId, serviceAccountId }, active: 'gcp.gce' },
    {
      instanceName: instance.name,
      region: instance.zone,
      publicIp: instance.publicIp,
      username: null,
    },
    () =>
      api.atlasStartGcpComputeSsh(
        teamId,
        projectId,
        instance.name,
        instance.zone,
        serviceAccountId,
      ),
  )
}
