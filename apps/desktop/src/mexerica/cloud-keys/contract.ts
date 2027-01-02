import type {
  CloudKeysAsk,
  CloudKeysAuto,
  CloudKeysGiven,
} from '../../../shared/mexerica/cloud-keys'

/** The cloud keys part of window.api (electron/mexerica/cloud-keys). */
export type CloudKeysWindowApi = {
  cloudKeysGive(teamId: string, ask: CloudKeysAsk, byItself: boolean): Promise<CloudKeysGiven>
  cloudKeysAuto(projectId: string): Promise<CloudKeysAuto>
  cloudKeysSetAuto(projectId: string, names: string[] | null): Promise<CloudKeysAuto>
}
