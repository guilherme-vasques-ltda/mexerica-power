import type {
  BoxAccount,
  BoxAccountBind,
  BoxAccountChange,
  BoxAccountsState,
} from '../../../shared/mexerica/box-accounts'

/** The computer account calls on the window API; the key only passes through to the server. */
export type BoxAccountsWindowApi = {
  mexericaBoxAccountsList(teamId: string): Promise<BoxAccountsState | null>
  mexericaBoxAccountBind(teamId: string, bind: BoxAccountBind): Promise<BoxAccount>
  mexericaBoxAccountChange(
    teamId: string,
    id: string,
    change: BoxAccountChange,
  ): Promise<BoxAccount>
  mexericaBoxAccountRemove(teamId: string, id: string): Promise<void>
}
