import { api } from '../../api'

import { openSshTab } from './openSshTab'

import type { AwsEc2Instance, AwsLightsailInstance } from '../../types'
import type { SshTabContext } from './sshTabContext'

export function openLightsailSsh(
  ctx: SshTabContext,
  params: {
    teamId: string
    accountId: string
    roleId?: string
    instance: AwsLightsailInstance
  },
) {
  const { teamId, accountId, roleId, instance } = params

  if (!instance.username || !instance.publicIp) {
    ctx.setError('This Lightsail instance has no public SSH endpoint.')

    return
  }

  openSshTab(
    ctx,
    { scope: { kind: 'aws-account', teamId, accountId, roleId }, active: 'aws.lightsail' },
    {
      instanceName: instance.name,
      region: instance.region,
      publicIp: instance.publicIp,
      username: instance.username,
    },
    () => api.atlasStartAwsLightsailSsh(teamId, accountId, instance.name, instance.region, roleId),
  )
}

export function openEc2Ssh(
  ctx: SshTabContext,
  params: { teamId: string; accountId: string; roleId?: string; instance: AwsEc2Instance },
) {
  const { teamId, accountId, roleId, instance } = params

  if (!instance.publicIp) {
    ctx.setError('This EC2 instance has no public IP.')

    return
  }

  openSshTab(
    ctx,
    { scope: { kind: 'aws-account', teamId, accountId, roleId }, active: 'aws.ec2' },
    {
      instanceName: instance.instanceId,
      region: instance.region,
      publicIp: instance.publicIp,
      username: null,
    },
    () =>
      api.atlasStartAwsEc2Ssh(
        teamId,
        accountId,
        instance.instanceId,
        instance.region,
        undefined,
        roleId,
      ),
  )
}
