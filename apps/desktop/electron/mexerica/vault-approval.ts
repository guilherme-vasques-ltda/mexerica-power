// Approving and removing a Vault device when the server asks for another enrolled device (MEP-539,
// "vaultApproval: 2"). Then a session not yet tied to this device proves it holds its key once and
// asks again; a server that does not announce it is asked exactly as before. Removing says which
// session ended: the removed device's own, none, or (for this device) none at all.
import { createHmac, createPrivateKey, createPublicKey, diffieHellman } from 'node:crypto'

import { signedIn } from '../account-request.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo } from '../atlas/error.ts'
import { approve, devices, forgetDevice, loadDevice } from '../vault/vault.ts'

import { untrust } from './vault-trust.ts'

const LABEL = 'mexerica-vault-proof-v1'
const X25519_PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex')
const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex')

export type Challenge = { challengeId: string; ephemeral: string; nonce: string }
/** What removing a device did; `sessionEnded` absent when the server does not say (an older one). */
export type Removal = { thisDevice: boolean; sessionEnded?: boolean }

type Deps = {
  call: typeof call
  userId: () => Promise<string | null | undefined>
  device: () => Promise<{ deviceId: string; privateKey: string } | null>
}

const live: Deps = { call, userId: async () => (await signedIn()).userId, device: loadDevice }

const field = (value: string | Buffer) => {
  const bytes = typeof value === 'string' ? Buffer.from(value) : value
  const length = Buffer.alloc(4)

  length.writeUInt32BE(bytes.length)

  return Buffer.concat([length, bytes])
}

/** The answer to a challenge: HMAC-SHA256 keyed by X25519 between this device and the challenge. */
export function proofAnswer(
  privateKey: Buffer,
  challenge: Challenge,
  at: { userId: string; deviceId: string },
) {
  const shared = diffieHellman({
    privateKey: createPrivateKey({
      key: Buffer.concat([X25519_PKCS8, privateKey]),
      format: 'der',
      type: 'pkcs8',
    }),
    publicKey: createPublicKey({
      key: Buffer.concat([X25519_SPKI, Buffer.from(challenge.ephemeral, 'base64')]),
      format: 'der',
      type: 'spki',
    }),
  })

  return createHmac('sha256', shared)
    .update(
      Buffer.concat([
        field(LABEL),
        field(at.userId),
        field(challenge.challengeId),
        field(at.deviceId),
        field(Buffer.from(challenge.nonce, 'base64')),
      ]),
    )
    .digest('base64')
}

export function vaultApproval(deps: Partial<Deps> = {}) {
  const d = { ...live, ...deps }

  /** Whether the server asks for another enrolled device; an older one answers nothing. */
  const announced = async () =>
    (
      await d
        .call<{ vaultApproval?: number }>('GET', '/mexerica-vault/capabilities')
        .catch(() => null)
    )?.vaultApproval === 2

  /** Ties this session to this device by answering a challenge with its key. */
  async function proveThisDevice() {
    const [device, userId] = await Promise.all([d.device(), d.userId()])

    if (!device || !userId) return false
    const id = encodeURIComponent(device.deviceId)
    const challenge = await d.call<Challenge>('POST', `/vault/devices/${id}/challenge`, undefined, {
      retry: false,
    })
    const answer = proofAnswer(Buffer.from(device.privateKey, 'base64'), challenge, {
      userId,
      deviceId: device.deviceId,
    })

    await d.call(
      'POST',
      '/vault/devices/proof',
      { challengeId: challenge.challengeId, answer },
      { retry: false },
    )

    return true
  }

  /** Runs `act`; when the server wants another enrolled device, proves this one and runs it again. */
  async function withProof<T>(act: () => Promise<T>): Promise<T> {
    try {
      return await act()
    } catch (error) {
      if (atlasErrorInfo(error).code !== 'vault_approver_required') throw error
      if (!(await announced()) || !(await proveThisDevice())) throw error

      return act()
    }
  }

  return {
    announced,
    withProof,

    approveDevice: (deviceId: string, fingerprint: string) =>
      withProof(() => approve(deviceId, fingerprint)),

    /** As vault.ts removes a device, and says what happened to its session. */
    async removeDevice(deviceId: string): Promise<Removal> {
      await untrust(deviceId, await devices())
      const answer = await withProof(() =>
        d.call<{ sessionEnded?: boolean } | null>(
          'DELETE',
          `/vault/devices/${encodeURIComponent(deviceId)}`,
          undefined,
          { retry: false },
        ),
      )
      const thisDevice = (await d.device())?.deviceId === deviceId

      if (thisDevice) await forgetDevice()

      return typeof answer?.sessionEnded === 'boolean'
        ? { thisDevice, sessionEnded: answer.sessionEnded }
        : { thisDevice }
    },
  }
}
