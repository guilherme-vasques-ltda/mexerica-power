import { ipcRenderer } from 'electron'

export const teamDataApi = {
  atlasPreviewTeamImport: () => ipcRenderer.invoke('atlas:previewTeamImport'),
  atlasConfirmTeamImport: (token: string, sourceMember?: string) =>
    ipcRenderer.invoke('atlas:confirmTeamImport', token, sourceMember),
  atlasCreateTeam: (name: string) => ipcRenderer.invoke('atlas:createTeam', name),
  atlasExportTeam: (teamId: string) => ipcRenderer.invoke('atlas:exportTeam', teamId),
  atlasInviteTeamMember: (teamId: string, inviteeEmail: string, role?: string) =>
    ipcRenderer.invoke('atlas:inviteTeamMember', teamId, inviteeEmail, role),
  atlasResendTeamInvitation: (teamId: string, invitationId: string) =>
    ipcRenderer.invoke('atlas:resendTeamInvitation', teamId, invitationId),
  atlasUpdateTeam: (teamId: string, input: { name: string }) =>
    ipcRenderer.invoke('atlas:updateTeam', teamId, input),
  atlasGetTeamRecallAccount: (teamId: string) =>
    ipcRenderer.invoke('atlas:getTeamRecallAccount', teamId),
  atlasSetTeamRecallAccount: (teamId: string, input: unknown) =>
    ipcRenderer.invoke('atlas:setTeamRecallAccount', teamId, input),
  atlasTestTeamRecallAccount: (teamId: string, input?: unknown) =>
    ipcRenderer.invoke('atlas:testTeamRecallAccount', teamId, input),
  atlasDeleteTeamRecallAccount: (teamId: string) =>
    ipcRenderer.invoke('atlas:deleteTeamRecallAccount', teamId),
  atlasGetTeamToolCredits: (teamId: string) =>
    ipcRenderer.invoke('atlas:getTeamToolCredits', teamId),
  atlasCreateTeamToolCreditsCheckout: (teamId: string, packId?: string) =>
    ipcRenderer.invoke('atlas:createTeamToolCreditsCheckout', teamId, packId),
}
