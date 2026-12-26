// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AtlasTeam, TeamInvitation, UserInfo } from '../../../types'

export type OnboardingFlowProps = {
  user: UserInfo
  /**
   * Whether the user can dismiss onboarding without finishing. True only when
   * onboarding was forced open for debugging (`window.onboarding()`); a genuine
   * new user must create a workspace before they can use the app.
   */
  dismissable: boolean
  /** Close without finishing — dev/debug escape hatch only. */
  onClose: () => void
  /** Create the first workspace (wraps atlasCreateTeam + adopts it as active). */
  onCreateWorkspace: (name: string) => Promise<AtlasTeam>
  /**
   * Pending invitations, offered before the account gets a team of its own.
   * Joining a team finishes onboarding.
   */
  pendingInvitations: TeamInvitation[]
  onInvitationsShown?: (shown: TeamInvitation[]) => void
  /** Accept an invitation; resolves the joined team's id. */
  onAcceptInvitation: (invitationId: string) => Promise<string>
  /**
   * Join a workspace advertising the user's email domain (discoverable teams
   * are fetched here, mirroring CreateOrJoinTeamView). Joining finishes
   * onboarding the same way accepting an invitation does.
   */
  onJoinDiscoverableTeam: (teamId: string) => Promise<void>
  /**
   * Sign out from inside the (non-dismissable) overlay — the escape hatch for
   * "this invitation went to my other account" situations.
   */
  onLogout?: () => void
  /** Finish onboarding and land in the app on the given team (if any). */
  onFinish: (teamId: string | null, channelId?: string) => void
}
