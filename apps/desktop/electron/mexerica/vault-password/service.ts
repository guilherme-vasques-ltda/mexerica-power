// The Vault password on Desktop (MEP-1017), when the server announces `vaultPassword: 1`. A device
// in the Vault creates it: it makes the Vault key, seals its private half under the password and
// wraps for it what it reads. A new computer types it and joins the Vault with no other device; a
// device already in it types it once, so it trusts the key as the person's and not the server's.
import { randomBytes } from 'node:crypto'

import { accountGone } from '../../account-request.ts'
import { atlasErrorInfo } from '../../atlas/error.ts'
import { t } from '../../main/i18n.ts'
import { publicKeyFromPrivate } from '../../vault/crypto.ts'
import { fail, devices } from '../../vault/vault.ts'
import { proofAnswer } from '../vault-approval.ts'
import { trustedPairs, printOf } from '../vault-trust.ts'

import { passwordApi, save } from './api.ts'
import {
  DEFAULT_KDF,
  MIN_PASSWORD_LENGTH,
  deriveKey,
  endorsementMac,
  newRecoveryKey,
  newVaultKey,
  normalizeSecret,
  openRecord,
  sealVaultKey,
} from './crypto.ts'
import { forgetVaultKey, loadVaultKey, saveVaultKey } from './local.ts'
import { rewrap, someUnread, trustEndorsed, vaultSync } from './sync.ts'

import type { OldWraps, PasswordApi, PasswordRecord } from './api.ts'
import type { SecretKind } from './crypto.ts'

export type PasswordDeps = {
  api: PasswordApi
  devices: typeof devices
  loadKey: typeof loadVaultKey
  saveKey: typeof saveVaultKey
  forgetKey: typeof forgetVaultKey
  sync: ReturnType<typeof vaultSync>
  someUnread: typeof someUnread
  trustEndorsed: typeof trustEndorsed
  trusted: typeof trustedPairs
}

const SYNC_EVERY_MS = 60_000

export function vaultPassword(deps: Partial<PasswordDeps> = {}) {
  const d: PasswordDeps = {
    api: passwordApi(),
    devices,
    loadKey: loadVaultKey,
    saveKey: saveVaultKey,
    forgetKey: forgetVaultKey,
    sync: vaultSync(),
    someUnread,
    trustEndorsed,
    trusted: trustedPairs,
    ...deps,
  }
  let lastSync = 0

  async function own() {
    const stored = await d.api.device()

    if (!stored) throw fail(t('Add this computer to your vault first.'))
    const privateKey = Buffer.from(stored.privateKey, 'base64')

    return {
      deviceId: stored.deviceId,
      privateKey,
      publicKey: publicKeyFromPrivate(privateKey).toString('base64'),
    }
  }

  /** The server's entry for this device, only when it lists the public key this device holds. */
  function listedSelf(
    listed: Awaited<ReturnType<typeof devices>>,
    mine: { deviceId: string; publicKey: string },
  ) {
    if (new Set(listed.map((one) => one.id)).size !== listed.length) throw mismatch()
    const me = listed.find((one) => one.id === mine.deviceId)

    if (me && me.publicKey !== mine.publicKey) throw mismatch()

    return me
  }

  const mismatch = () =>
    fail(t('The vault sent a key that does not match this computer. Nothing was changed.'))

  /** The Vault key kept here, only when its private half yields the record's public key. */
  async function held(record: PasswordRecord | null) {
    const kept = await d.loadKey()

    if (!record || kept?.publicKey !== record.publicKey) return null
    const privateKey = Buffer.from(kept.privateKey, 'base64')

    return publicKeyFromPrivate(privateKey).toString('base64') === record.publicKey
      ? privateKey
      : null
  }

  async function syncNow(record: PasswordRecord, vaultKey: Buffer) {
    if (publicKeyFromPrivate(vaultKey).toString('base64') !== record.publicKey) throw mismatch()
    const [userId, mine] = await Promise.all([d.api.userId(), own()])
    const me = listedSelf(await d.devices(), mine)

    if (!me) {
      await d.forgetKey()

      return
    }
    if (me.state !== 'enrolled') return
    lastSync = Date.now()
    await d.trustEndorsed(record, vaultKey, { userId, ownId: mine.deviceId })
    await d.sync(
      {
        userId,
        own: mine,
        vault: { privateKey: vaultKey, publicKey: Buffer.from(record.publicKey, 'base64') },
      },
      await d.api.wraps(),
      (wraps) => d.api.putWraps(record.publicKey, wraps),
    )
  }

  /**
   * After a create or an unlock, which already stand: a failed pass is taken again by the next
   * status read. This app's own refusal (a key that does not match) and a changed account still throw.
   */
  async function syncAfter(record: PasswordRecord, vaultKey: Buffer) {
    try {
      await syncNow(record, vaultKey)
    } catch (error) {
      if (atlasErrorInfo(error).code === 'vault_desktop' || accountGone(error)) throw error
      lastSync = 0
    }
  }

  /**
   * What a new Vault key takes over from `oldKey`, so nothing only the old one opens is left
   * behind, read here or not. A server that takes no wraps with the key drops the old ones: there
   * a pass runs first, and no new key is made while the old one opens something not read here.
   */
  async function oldWraps(
    record: PasswordRecord,
    oldKey: Buffer,
    at: { userId: string; ownId: string; publicKey: Buffer },
  ): Promise<Partial<OldWraps>> {
    if (await d.api.takesWraps())
      return rewrap(await d.api.wraps(), at.userId, oldKey, at.publicKey)
    await syncNow(record, oldKey)
    const live = (await d.api.wraps()).filter((one) => !one.stale)
    const { wraps } = rewrap(live, at.userId, oldKey, at.publicKey)

    if (wraps.length && (await d.someUnread(at.ownId, wraps)))
      throw fail(
        t(
          'Some items in your vault have not reached this device yet, so the password was not changed. Try again in a few minutes, or change it on a device that opens them.',
        ),
      )

    return {}
  }

  return {
    async status() {
      if (!(await d.api.available())) return { available: false, set: false, unlockedHere: false }
      const record = await d.api.record()
      const key = await held(record)

      if (record && key && Date.now() - lastSync > SYNC_EVERY_MS)
        void syncNow(record, key).catch(() => null)

      return {
        available: true,
        set: Boolean(record),
        kind: record?.kind,
        unlockedHere: Boolean(key),
      }
    },

    newRecoveryKey: () => newRecoveryKey(),

    /**
     * Creates the password, or changes it from a device that holds the Vault key. `fresh` makes a
     * new Vault key: someone who saw the old password and its seal no longer opens anything new,
     * and the new password opens all the old one did.
     */
    async create(kind: SecretKind, secret: string, fresh = false): Promise<void> {
      if (kind === 'password' && normalizeSecret(kind, secret).length < MIN_PASSWORD_LENGTH)
        throw fail(t('Use at least {count} characters.', { count: String(MIN_PASSWORD_LENGTH) }))
      if (kind === 'generated' && normalizeSecret(kind, secret).length !== 24)
        throw fail(t('This key is not complete.'))
      const [userId, mine, record] = await Promise.all([d.api.userId(), own(), d.api.record()])
      const kept = await held(record)

      if (record && !kept) throw fail(t('Type the current vault password on this computer first.'))
      const pair =
        kept && !fresh
          ? { privateKey: kept, publicKey: Buffer.from(record!.publicKey, 'base64') }
          : newVaultKey()
      const publicKey = pair.publicKey.toString('base64')
      const salt = randomBytes(16).toString('base64')
      const derived = await deriveKey(kind, secret, Buffer.from(salt, 'base64'), DEFAULT_KDF)
      const sealed = sealVaultKey(derived, pair.privateKey, {
        userId,
        kind,
        kdf: DEFAULT_KDF,
        salt,
        publicKey,
      })
      const listed = await d.devices()

      if (listedSelf(listed, mine)?.state !== 'enrolled')
        throw fail(t('Add this computer to your vault first.'))
      const trusted = await d.trusted()
      const others = listed.filter(
        (one) =>
          one.id !== mine.deviceId &&
          one.state === 'enrolled' &&
          !one.computer &&
          trusted.has(`${one.id}\t${printOf(one.publicKey)}`),
      )
      const endorsements = [
        { id: mine.deviceId, publicKey: mine.publicKey },
        ...others.map((one) => ({ id: one.id, publicKey: one.publicKey })),
      ].map((one) => ({
        deviceId: one.id,
        mac: endorsementMac(pair.privateKey, {
          userId,
          deviceId: one.id,
          devicePublicKey: one.publicKey,
        }),
      }))
      const taken =
        record && kept && fresh
          ? await oldWraps(record, kept, {
              userId,
              ownId: mine.deviceId,
              publicKey: pair.publicKey,
            })
          : {}
      const password = await save(d.api, {
        ...taken,
        kind,
        kdf: DEFAULT_KDF,
        salt,
        publicKey,
        sealed,
        previous: record?.id ?? null,
        endorsements,
      })

      if (password.publicKey !== publicKey) throw mismatch()
      await d.saveKey({ publicKey, privateKey: pair.privateKey.toString('base64') })
      await syncAfter(password, pair.privateKey)
    },

    /**
     * Types the password on this computer. Waiting for approval, it joins the Vault with no other
     * device; already in it, it trusts the Vault key from now on and wraps for it.
     */
    async unlock(secret: string): Promise<void> {
      const [userId, mine, record] = await Promise.all([d.api.userId(), own(), d.api.record()])

      if (!record) throw fail(t('This vault has no password yet.'))
      const vaultKey = await openRecord(record, userId, secret)

      if (!vaultKey) throw fail(t('This is not the vault password.'))
      if (publicKeyFromPrivate(vaultKey).toString('base64') !== record.publicKey) throw mismatch()
      const me = listedSelf(await d.devices(), mine)

      if (!me) throw fail(t('Add this computer to your vault first.'))
      const endorsement = endorsementMac(vaultKey, {
        userId,
        deviceId: me.id,
        devicePublicKey: mine.publicKey,
      })

      if (me.state === 'pending') {
        const challenge = await d.api.challenge(me.id)
        const answer = proofAnswer(vaultKey, challenge, { userId, deviceId: me.id })

        await d.api.enroll(challenge.challengeId, answer, endorsement)
      } else {
        await d.api.endorse(record.publicKey, me.id, endorsement)
      }
      await d.saveKey({ publicKey: record.publicKey, privateKey: vaultKey.toString('base64') })
      await syncAfter(record, vaultKey)
    },

    async sync(): Promise<void> {
      const record = await d.api.record()
      const key = await held(record)

      if (record && key) await syncNow(record, key)
    },
  }
}
