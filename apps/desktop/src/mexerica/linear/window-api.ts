import type { LinearAccountView, LinearStatus, LinearVerb } from '../../../shared/mexerica/linear'
import type {
  LinearTaskConfirmation,
  LinearTaskConfirmInput,
  LinearTaskPreview,
  LinearTaskPreviewInput,
} from '../../../shared/mexerica/linear-task'

/** The Linear page's calls on the window API; the key goes to main once and never comes back. */
export type LinearWindowApi = {
  mexericaLinearList(teamId: string): Promise<LinearStatus | null>
  mexericaLinearTaskPreview(
    teamId: string,
    input: LinearTaskPreviewInput,
  ): Promise<LinearTaskPreview>
  mexericaLinearTaskConfirm(
    teamId: string,
    input: LinearTaskConfirmInput,
  ): Promise<LinearTaskConfirmation>
  mexericaLinearConnectKey(teamId: string, key: string): Promise<LinearAccountView>
  mexericaLinearRenameKey(
    teamId: string,
    keyId: string,
    name: string | null,
  ): Promise<LinearAccountView>
  mexericaLinearDisconnectKey(teamId: string, keyId: string): Promise<void>
  mexericaLinearSetBot(
    teamId: string,
    accountId: string,
    botId: string,
    verbs: LinearVerb[],
  ): Promise<LinearAccountView>
  mexericaLinearSetNewBots(
    teamId: string,
    accountId: string,
    verbs: LinearVerb[],
  ): Promise<LinearAccountView>
}
