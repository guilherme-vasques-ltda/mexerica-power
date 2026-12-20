import { getGithubAppSlug } from '@/lib/byos/github-app-auth'

import { resolveVerifiedActorUserId } from './auth'
import {
  checkGithubWritePermission,
  findGithubConfirmationComment,
  findTeamsForGithubInstallation,
  postGithubConfirmationComment,
} from './github-api'
import {
  claimBotDispatchConfirmation,
  isOwnDispatchedComment,
  markBotDispatchConfirmed,
  releaseBotDispatchConfirmation,
  runConfirmationOnce,
} from './idempotency'
import { findBotResourceSessionIds, listTeamBots } from './session'

import type { ParsedGithubDispatchEvent } from './github-parse'
import type { BotDispatchDeliveryKey } from './idempotency'
import type { BotTurnDeps } from './session'
import type { AgentConversation } from '@/lib/agent/db'

export type GithubDispatchDeps = Pick<
  BotTurnDeps,
  'claimConfirmation' | 'markConfirmed' | 'releaseConfirmation'
> & {
  appSlug?: string
  findTeamsForInstallation: typeof findTeamsForGithubInstallation
  checkWritePermission: typeof checkGithubWritePermission
  isOwnComment: (commentId: string | undefined) => Promise<boolean>
  resolveVerifiedActor: (providerUserId: string, teamId: string) => Promise<string | null>
  listTeamBots: (teamId: string) => Promise<AgentConversation[]>
  findBotResourceSessionIds: typeof findBotResourceSessionIds
  findExistingComment: typeof findGithubConfirmationComment
  postComment: typeof postGithubConfirmationComment
  turnDeps?: Partial<BotTurnDeps>
}

export function resolveGithubDeps(deps?: Partial<GithubDispatchDeps>): GithubDispatchDeps {
  const turn = deps?.turnDeps

  return {
    appSlug: getGithubAppSlug(),
    findTeamsForInstallation: findTeamsForGithubInstallation,
    checkWritePermission: checkGithubWritePermission,
    isOwnComment: (id) => isOwnDispatchedComment('github', id),
    resolveVerifiedActor: (providerUserId, teamId) =>
      resolveVerifiedActorUserId({ provider: 'github', providerUserId, teamId }),
    listTeamBots,
    findBotResourceSessionIds,
    findExistingComment: findGithubConfirmationComment,
    postComment: postGithubConfirmationComment,
    ...deps,
    claimConfirmation:
      deps?.claimConfirmation ?? turn?.claimConfirmation ?? claimBotDispatchConfirmation,
    markConfirmed: deps?.markConfirmed ?? turn?.markConfirmed ?? markBotDispatchConfirmed,
    releaseConfirmation:
      deps?.releaseConfirmation ?? turn?.releaseConfirmation ?? releaseBotDispatchConfirmation,
  }
}

export async function postGithubConfirmationOnce(
  deps: GithubDispatchDeps,
  parsed: ParsedGithubDispatchEvent,
  deliveryKey: BotDispatchDeliveryKey,
  botTitle: string,
  sessionId: string,
): Promise<void> {
  const { installationId, repository, issueNumber } = parsed

  await runConfirmationOnce({
    deliveryKey,
    botTitle,
    sessionId,
    claimConfirmation: deps.claimConfirmation,
    markConfirmed: deps.markConfirmed,
    releaseConfirmation: deps.releaseConfirmation,
    findExisting: (marker, since) =>
      deps.findExistingComment(installationId, repository, issueNumber, marker, {
        appSlug: deps.appSlug,
        since,
      }),
    postNew: (body) => deps.postComment(installationId, repository, issueNumber, body),
    logEventName: 'mexerica.bot_dispatch.github.comment_failed',
    logFields: { installation_id: installationId, repository, issue_number: issueNumber },
  })
}
