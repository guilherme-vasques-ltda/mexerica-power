import * as atlas from '../atlas'

export const accountsChannels = {
  'atlas:getApiUrl': () => atlas.getApiUrl(),
  'atlas:listAwsAccounts': (_e: unknown, teamId: string) => atlas.listAwsAccounts(teamId),
  'atlas:listGcpProjects': (_e: unknown, teamId: string) => atlas.listGcpProjects(teamId),
  'atlas:bindAwsAccount': (_e: unknown, teamId: string, roleArn: string) =>
    atlas.bindAwsAccount(teamId, roleArn),
  'atlas:unbindAwsAccount': (_e: unknown, teamId: string, accountId: string, roleId?: string) =>
    atlas.unbindAwsAccount(teamId, accountId, roleId),
  'atlas:getAwsAccountAccess': (_e: unknown, teamId: string, accountId: string, roleId?: string) =>
    atlas.getAwsAccountAccess(teamId, accountId, roleId),
  'atlas:updateAwsAccountAccess': (
    _e: unknown,
    teamId: string,
    accountId: string,
    access: Pick<atlas.BindingAccess, 'memberAllowList'>,
    roleId?: string,
  ) => atlas.updateAwsAccountAccess(teamId, accountId, access, roleId),
  'atlas:bindGcpProject': (
    _e: unknown,
    teamId: string,
    serviceAccountEmail: string,
    projectId: string,
  ) => atlas.bindGcpProject(teamId, serviceAccountEmail, projectId),
  'atlas:unbindGcpProject': (
    _e: unknown,
    teamId: string,
    projectId: string,
    serviceAccountId?: string,
  ) => atlas.unbindGcpProject(teamId, projectId, serviceAccountId),
  'atlas:getGcpProjectAccess': (
    _e: unknown,
    teamId: string,
    projectId: string,
    serviceAccountId?: string,
  ) => atlas.getGcpProjectAccess(teamId, projectId, serviceAccountId),
  'atlas:updateGcpProjectAccess': (
    _e: unknown,
    teamId: string,
    projectId: string,
    access: Pick<atlas.BindingAccess, 'memberAllowList'>,
    serviceAccountId?: string,
  ) => atlas.updateGcpProjectAccess(teamId, projectId, access, serviceAccountId),
  'atlas:unbindCloudflareAccount': (_e: unknown, teamId: string, accountId: string) =>
    atlas.unbindCloudflareAccount(teamId, accountId),
} as const
