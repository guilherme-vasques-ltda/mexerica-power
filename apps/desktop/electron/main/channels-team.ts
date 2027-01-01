// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import * as atlas from '../atlas'
import { listTeamsKept } from '../mexerica/kept-chats/requests'
import * as discordInstall from '../discord-install'
import * as slackInstall from '../slack-install'

import { dashboardChannels } from './channels-dashboards'
import { designChannels } from './channels-designs'
import { skillChannels } from './channels-skills'
import { migrationChannels } from './channels-team-migration'

import type {
  SaveTeamRecallAccountInput,
  TestTeamRecallAccountInput,
} from '../../src/mexerica/meetings/recall-byok-types'
import type { RuntimeQuotaHistoryRange, UpdateRuntimeInput } from '../../src/types/runtime'
import type {
  CloudCustomerReserveRequest,
  CloudCustomerResumeRequest,
  CloudCustomerSelection,
} from '../../shared/mexerica/cloud-customer.ts'

export const teamChannels = {
  ...migrationChannels,
  'atlas:readMexericaCloud': (_e: unknown, teamId: string, selection?: CloudCustomerSelection) =>
    atlas.readMexericaCloud(teamId, selection),
  'atlas:reserveMexericaCloud': (
    _e: unknown,
    teamId: string,
    request: CloudCustomerReserveRequest,
  ) => atlas.reserveMexericaCloud(teamId, request),
  'atlas:resumeMexericaCloud': (
    _e: unknown,
    teamId: string,
    request: CloudCustomerResumeRequest,
  ) => atlas.resumeMexericaCloud(teamId, request),
  'atlas:notifyMeMexericaCloud': (_e: unknown, teamId: string) =>
    atlas.notifyMeMexericaCloud(teamId),
  'atlas:removeMexericaCloudNotification': (_e: unknown, teamId: string) =>
    atlas.removeMexericaCloudNotification(teamId),
  'atlas:getTeamGoogleClient': (_e: unknown, teamId: string) => atlas.getTeamGoogleClient(teamId),
  'atlas:setTeamGoogleClient': (
    _e: unknown,
    teamId: string,
    clientId: string,
    clientSecret: string,
  ) => atlas.setTeamGoogleClient(teamId, clientId, clientSecret),
  'atlas:deleteTeamGoogleClient': (_e: unknown, teamId: string) =>
    atlas.deleteTeamGoogleClient(teamId),
  'atlas:getTeamRecallAccount': (_e: unknown, teamId: string) => atlas.getTeamRecallAccount(teamId),
  'atlas:setTeamRecallAccount': (_e: unknown, teamId: string, input: SaveTeamRecallAccountInput) =>
    atlas.setTeamRecallAccount(teamId, input),
  'atlas:testTeamRecallAccount': (
    _e: unknown,
    teamId: string,
    input?: TestTeamRecallAccountInput,
  ) => atlas.testTeamRecallAccount(teamId, input),
  'atlas:deleteTeamRecallAccount': (_e: unknown, teamId: string) =>
    atlas.deleteTeamRecallAccount(teamId),
  'atlas:startRuntimeLogin': (_e: unknown, teamId: string, runtimeId: string) =>
    atlas.startRuntimeLogin(teamId, runtimeId),
  'atlas:getRuntimeLogin': (_e: unknown, teamId: string, runtimeId: string) =>
    atlas.getRuntimeLogin(teamId, runtimeId),
  'atlas:cancelRuntimeLogin': (_e: unknown, teamId: string, runtimeId: string, attemptId: string) =>
    atlas.cancelRuntimeLogin(teamId, runtimeId, attemptId),
  'atlas:submitRuntimeLoginCode': (
    _e: unknown,
    teamId: string,
    runtimeId: string,
    attemptId: string,
    code: string,
  ) => atlas.submitRuntimeLoginCode(teamId, runtimeId, attemptId, code),
  'atlas:listRuntimeInstances': (_e: unknown, teamId: string) => atlas.listRuntimeInstances(teamId),
  'atlas:listRuntimeQuotas': (_e: unknown, teamId: string) => atlas.listRuntimeQuotas(teamId),
  'atlas:getRuntimeQuotaHistory': (_e: unknown, teamId: string, range: RuntimeQuotaHistoryRange) =>
    atlas.getRuntimeQuotaHistory(teamId, range),
  'atlas:updateRuntimeInstance': (
    _e: unknown,
    teamId: string,
    runtimeId: string,
    input: UpdateRuntimeInput,
  ) => atlas.updateRuntimeInstance(teamId, runtimeId, input),
  'atlas:removeRuntimeInstance': (_e: unknown, teamId: string, runtimeId: string) =>
    atlas.removeRuntimeInstance(teamId, runtimeId),
  'atlas:readRuntimeFile': (
    _e: unknown,
    teamId: string,
    runtimeId: string,
    sessionId: string,
    path: string,
  ) => atlas.readRuntimeFile(teamId, runtimeId, sessionId, path),
  'atlas:transferRuntimeFile': (
    _e: unknown,
    teamId: string,
    runtimeId: string,
    sessionId: string,
    path: string,
  ) => atlas.transferRuntimeFile(teamId, runtimeId, sessionId, path),
  'atlas:listRuntimeFiles': (
    _e: unknown,
    teamId: string,
    runtimeId: string,
    sessionId: string,
    path: string,
  ) => atlas.listRuntimeFiles(teamId, runtimeId, sessionId, path),
  'atlas:getRuntimeModelConfig': (_e: unknown, ...args: [string, string, Record<string, string>]) =>
    atlas.getRuntimeModelConfig(...args),
  'atlas:requestRuntimeUpdate': (_e: unknown, teamId: string, runtimeId: string) =>
    atlas.requestRuntimeUpdate(teamId, runtimeId),
  'atlas:getRuntimeInstanceStatus': (
    _e: unknown,
    teamId: string,
    runtimeId: string,
    wake?: boolean,
  ) => atlas.getRuntimeInstanceStatus(teamId, runtimeId, wake),
  'atlas:getRuntimeInstanceMetrics': (
    _e: unknown,
    teamId: string,
    runtimeId: string,
    hours: number,
  ) => atlas.getRuntimeInstanceMetrics(teamId, runtimeId, hours),
  'atlas:listTeams': () => listTeamsKept(),
  'atlas:getSidebarFavorites': (_e: unknown, teamId: string) => atlas.getSidebarFavorites(teamId),
  'atlas:putSidebarFavorites': (
    _e: unknown,
    teamId: string,
    entries: atlas.SidebarFavoriteCloudEntry[],
    expectedRevision: number,
  ) => atlas.putSidebarFavorites(teamId, entries, expectedRevision),
  'atlas:getHomeLayout': (_e: unknown, teamId: string) => atlas.getHomeLayout(teamId),
  'atlas:getRuntimeFallback': (_e: unknown, teamId: string) => atlas.getRuntimeFallback(teamId),
  'atlas:putRuntimeFallback': (
    _e: unknown,
    teamId: string,
    runtimeId: string,
    fallbackRuntimeId: string | null,
  ) => atlas.putRuntimeFallback(teamId, runtimeId, fallbackRuntimeId),
  'atlas:getTeamActivity': (_e: unknown, teamId: string, range: string) =>
    atlas.getTeamActivity(teamId, range),
  'atlas:putHomeLayout': (
    _e: unknown,
    teamId: string,
    scope: 'personal' | 'team',
    layout: unknown,
  ) => atlas.putHomeLayout(teamId, scope, layout),
  'arch:listDiagrams': (_e: unknown, teamId: string) => atlas.archListDiagrams(teamId),
  'arch:getDiagram': (_e: unknown, teamId: string, diagramId: string) =>
    atlas.archGetDiagram(teamId, diagramId),
  'arch:stamp': (_e: unknown, teamId: string, id: string) => atlas.archStamp(teamId, id),
  'arch:createDiagram': (_e: unknown, teamId: string, name: string, contents?: object) =>
    atlas.archCreateDiagram(teamId, name, contents),
  'arch:saveDiagram': (
    _e: unknown,
    teamId: string,
    diagramId: string,
    patch: Parameters<typeof atlas.archSaveDiagram>[2],
  ) => atlas.archSaveDiagram(teamId, diagramId, patch),
  'arch:deleteDiagram': (_e: unknown, teamId: string, diagramId: string) =>
    atlas.archDeleteDiagram(teamId, diagramId),
  ...dashboardChannels,
  ...skillChannels,
  ...designChannels,
  'voice:transcribe': (
    _e: unknown,
    teamId: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    prompt?: string,
  ) => atlas.voiceTranscribe(teamId, file, prompt),
  'atlas:createTeam': (_e: unknown, name: string) => atlas.createTeam(name),
  'atlas:updateTeam': (_e: unknown, teamId: string, input: { name: string }) =>
    atlas.updateTeam(teamId, input),
  'atlas:setTeamAvatar': (_e: unknown, teamId: string, image: Uint8Array | null) =>
    atlas.setTeamAvatar(teamId, image),
  'atlas:setTeamEmailDomainDiscovery': (_e: unknown, teamId: string, enabled: boolean) =>
    atlas.setTeamEmailDomainDiscovery(teamId, enabled),
  'atlas:listDiscoverableTeams': () => atlas.listDiscoverableTeams(),
  'atlas:joinDiscoverableTeam': (_e: unknown, teamId: string) => atlas.joinDiscoverableTeam(teamId),
  'atlas:listTeamMembers': (_e: unknown, teamId: string, includeRemoved?: boolean) =>
    atlas.listTeamMembers(teamId, includeRemoved),
  'atlas:listTeamInvitations': (_e: unknown, teamId: string) => atlas.listTeamInvitations(teamId),
  'atlas:cancelTeamInvitation': (_e: unknown, teamId: string, invitationId: string) =>
    atlas.cancelTeamInvitation(teamId, invitationId),
  'atlas:removeTeamMember': (_e: unknown, teamId: string, memberId: string) =>
    atlas.removeTeamMember(teamId, memberId),
  'atlas:deleteTeam': (_e: unknown, teamId: string) => atlas.deleteTeam(teamId),
  'atlas:leaveTeam': (_e: unknown, teamId: string) => atlas.leaveTeam(teamId),
  'atlas:transferTeamOwnership': (_e: unknown, teamId: string, userId: string) =>
    atlas.transferTeamOwnership(teamId, userId),
  'atlas:updateTeamMemberRole': (
    _e: unknown,
    teamId: string,
    memberId: string,
    role: atlas.TeamRole,
  ) => atlas.updateTeamMemberRole(teamId, memberId, role),
  'atlas:listMyInvitations': () => atlas.listMyInvitations(),
  'atlas:acceptInvitation': (_e: unknown, invitationId: string) =>
    atlas.acceptInvitation(invitationId),
  'atlas:rejectInvitation': (_e: unknown, invitationId: string) =>
    atlas.rejectInvitation(invitationId),
  'atlas:listSlackChannelMappings': (_e: unknown, teamId: string) =>
    atlas.listSlackChannelMappings(teamId),
  'atlas:getSlackConnectionStatus': (_e: unknown, teamId: string) =>
    atlas.getSlackConnectionStatus(teamId),
  'atlas:getSlackInstallation': (_e: unknown, teamId: string) => atlas.getSlackInstallation(teamId),
  'atlas:startSlackInstall': (_e: unknown, teamId: string) => slackInstall.startInstall(teamId),
  'atlas:getDiscordConnection': (_e: unknown, teamId: string) => atlas.getDiscordConnection(teamId),
  'atlas:disconnectDiscord': (_e: unknown, teamId: string) => atlas.disconnectDiscord(teamId),
  'atlas:startDiscordInstall': (_e: unknown, teamId: string) =>
    discordInstall.startOAuth(teamId, 'install'),
  'atlas:startDiscordLink': (_e: unknown, teamId: string) =>
    discordInstall.startOAuth(teamId, 'link'),
  'atlas:cancelSlackOAuth': (_e: unknown, teamId: string) => slackInstall.cancelPending(teamId),
  'atlas:disconnectSlack': (_e: unknown, teamId: string) => atlas.disconnectSlack(teamId),
  'atlas:listSlackChannels': (_e: unknown, teamId: string) => atlas.listSlackChannels(teamId),
  'atlas:getMySlackUserMapping': (_e: unknown, teamId: string) =>
    atlas.getMySlackUserMapping(teamId),
  'atlas:setSlackChannelBot': (
    _e: unknown,
    teamId: string,
    channel: { slackWorkspaceId: string; slackChannelId: string },
    botSessionId: string,
    answers: boolean,
  ) => atlas.setSlackChannelBot(teamId, channel, botSessionId, answers),
  'atlas:upsertSlackChannelMapping': (
    _e: unknown,
    teamId: string,
    input: { slackWorkspaceId: string; slackChannelId: string; enabled?: boolean },
  ) => atlas.upsertSlackChannelMapping(teamId, input),
  'atlas:deleteSlackChannelMapping': (
    _e: unknown,
    teamId: string,
    slackWorkspaceId: string,
    slackChannelId: string,
  ) => atlas.deleteSlackChannelMapping(teamId, slackWorkspaceId, slackChannelId),
  'atlas:getLarkInstallation': (_e: unknown, teamId: string) => atlas.getLarkInstallation(teamId),
  'atlas:getLarkConnectionStatus': (_e: unknown, teamId: string) =>
    atlas.getLarkConnectionStatus(teamId),
  'atlas:bindLark': (_e: unknown, teamId: string, input: atlas.LarkBindInput) =>
    atlas.bindLark(teamId, input),
  'atlas:disconnectLark': (_e: unknown, teamId: string) => atlas.disconnectLark(teamId),
  'atlas:listLarkChatMappings': (_e: unknown, teamId: string) => atlas.listLarkChatMappings(teamId),
  'atlas:listLarkAvailableChats': (_e: unknown, teamId: string) =>
    atlas.listLarkAvailableChats(teamId),
  'atlas:upsertLarkChatMapping': (
    _e: unknown,
    teamId: string,
    input: { chatId: string; enabled?: boolean; name?: string },
  ) => atlas.upsertLarkChatMapping(teamId, input),
  'atlas:listLarkUserMappings': (_e: unknown, teamId: string) => atlas.listLarkUserMappings(teamId),
  'atlas:deleteLarkUserMapping': (_e: unknown, teamId: string, openId: string) =>
    atlas.deleteLarkUserMapping(teamId, openId),
  'atlas:createLarkPairCode': (_e: unknown, teamId: string) => atlas.createLarkPairCode(teamId),
  'atlas:getWhatsAppStatus': (_e: unknown, teamId: string) => atlas.getWhatsAppStatus(teamId),
  'atlas:connectWhatsApp': (_e: unknown, teamId: string, apiKey: string) =>
    atlas.connectWhatsApp(teamId, apiKey),
  'atlas:disconnectWhatsApp': (_e: unknown, teamId: string) => atlas.disconnectWhatsApp(teamId),
  'atlas:getTeamToolCredits': (_e: unknown, teamId: string) => atlas.getTeamToolCredits(teamId),
  'atlas:createTeamToolCreditsCheckout': (_e: unknown, teamId: string, packId?: string) =>
    atlas.createTeamToolCreditsCheckout(teamId, packId),
} as const
