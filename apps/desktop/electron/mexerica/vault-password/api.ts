// The server side of the Vault password as this app calls it (MEP-1017): the record, the proofs
// and the wraps. A write the server refuses until this sign-in is tied to this device proves this
// device's key once and is asked again.
import { accountGone, signedIn } from '../../account-request.ts'
import { call } from '../../atlas/client.ts'
import { atlasErrorInfo } from '../../atlas/error.ts'
import { t } from '../../main/i18n.ts'
import { fail, loadDevice } from '../../vault/vault.ts'
import { proofAnswer } from '../vault-approval.ts'

import type { Challenge } from '../vault-approval.ts'
import type { Kdf, SecretKind } from './crypto.ts'

export type PasswordRecord = {
  id: string
  version: 1
  kind: SecretKind
  kdf: Kdf
  salt: string
  publicKey: string
  sealed: string
  endorsements: { deviceId: string; mac: string }[]
}
export type Wrap = { target: 'item' | 'entry'; ref: string; revision: string; wrapped: string }
export type ListedWrap = Wrap & { stale: boolean }
/** The old Vault key's wraps, as they go with a new one. */
export type OldWraps = { wraps: Wrap[]; unopened: Omit<Wrap, 'wrapped'>[] }

export type ApiDeps = {
  call: typeof call
  userId: () => Promise<string>
  device: typeof loadDevice
}

const live: ApiDeps = {
  call,
  userId: async () => {
    const { userId } = await signedIn()

    if (!userId) throw fail(t('Sign in again to use the vault.'))

    return userId
  },
  device: loadDevice,
}

const base = '/mexerica-vault/password'
const once = { retry: false } as const

export function passwordApi(deps: Partial<ApiDeps> = {}) {
  const d = { ...live, ...deps }

  /** Ties this sign-in to this device by answering a challenge with its own key. */
  async function proveHolder() {
    const [device, userId] = await Promise.all([d.device(), d.userId()])

    if (!device) throw fail(t('Add this computer to your vault first.'))
    const challenge = await d.call<Challenge>(
      'POST',
      `${base}/holder/challenge`,
      { deviceId: device.deviceId },
      once,
    )
    const answer = proofAnswer(Buffer.from(device.privateKey, 'base64'), challenge, {
      userId,
      deviceId: device.deviceId,
    })

    await d.call(
      'POST',
      `${base}/holder/proof`,
      { challengeId: challenge.challengeId, answer },
      once,
    )
  }

  async function asHolder<T>(act: () => Promise<T>): Promise<T> {
    try {
      return await act()
    } catch (error) {
      if (atlasErrorInfo(error).code !== 'vault_password_holder_required') throw error
      await proveHolder()

      return act()
    }
  }

  const capabilities = () =>
    d
      .call<{ vaultPassword?: number; vaultPasswordWraps?: number }>(
        'GET',
        '/mexerica-vault/capabilities',
      )
      .catch(() => null)

  return {
    userId: d.userId,
    device: d.device,
    asHolder,

    async available(): Promise<boolean> {
      return (await capabilities())?.vaultPassword === 1
    },

    /** Whether the server takes the old wraps in the same write as a new Vault key. */
    async takesWraps(): Promise<boolean> {
      return (await capabilities())?.vaultPasswordWraps === 1
    },

    async record(): Promise<PasswordRecord | null> {
      return (await d.call<{ password: PasswordRecord | null }>('GET', base)).password
    },

    put: (
      write: Omit<PasswordRecord, 'id' | 'version'> & {
        previous: string | null
      } & Partial<OldWraps>,
    ) => asHolder(() => d.call<{ password: PasswordRecord }>('PUT', base, write, once)),

    endorse: (publicKey: string, deviceId: string, mac: string) =>
      asHolder(() => d.call('POST', `${base}/endorsements`, { publicKey, deviceId, mac }, once)),

    challenge: (deviceId: string) =>
      d.call<Challenge>('POST', `${base}/challenge`, { deviceId }, once),

    enroll: (challengeId: string, answer: string, endorsement: string) =>
      d.call('POST', `${base}/enroll`, { challengeId, answer, endorsement }, once),

    async wraps(): Promise<ListedWrap[]> {
      return (await d.call<{ wraps: ListedWrap[] }>('GET', `${base}/wraps`)).wraps
    },

    async putWraps(publicKey: string, wraps: Wrap[]) {
      for (let at = 0; at < wraps.length; at += 200)
        await asHolder(() =>
          d.call('PUT', `${base}/wraps`, { publicKey, wraps: wraps.slice(at, at + 200) }, once),
        )
    },
  }
}

export type PasswordApi = ReturnType<typeof passwordApi>

/**
 * Writes the record. When the write fails, the server is asked what it holds: a record with this
 * very seal is this write, whose answer was lost, so it stands. Anything else is the failure it was.
 */
export async function save(
  api: Pick<PasswordApi, 'put' | 'record'>,
  write: Parameters<PasswordApi['put']>[0],
): Promise<PasswordRecord> {
  try {
    return (await api.put(write)).password
  } catch (error) {
    if (accountGone(error)) throw error
    const now = await api.record().catch(() => null)

    if (now?.sealed !== write.sealed || now.publicKey !== write.publicKey) throw error

    return now
  }
}
