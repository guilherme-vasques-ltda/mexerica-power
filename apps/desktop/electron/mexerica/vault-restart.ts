// Starting the Vault again after losing every device in it (MEP-539), when the server announces
// `vaultRestart: 1`. The person confirms who they are again in this sign-in (password, a social
// sign-in in the system browser, a mailed code, the second factor); the challenge and its receipt
// stay in this process. The new device's key is made here and replaces the old one only once the
// server took it. Nothing here runs against a server that does not announce it.
import os from 'node:os'

import { call } from '../atlas/client.ts'
import { atlasErrorInfo } from '../atlas/error.ts'
import { openExternal } from '../main/open-external.ts'

import { pendingKey } from './vault-restart-pending.ts'
import { generateDeviceKey } from '../vault/crypto.ts'
import { fail, forgetDevice, saveDevice } from '../vault/vault.ts'

import type {
  RestartAnswers,
  RestartDone,
  RestartMethod,
  RestartNotice,
  RestartProgress,
  RestartStep,
} from '../../src/mexerica/vault-restart/contract'

type Challenge = { challengeId: string; steps: RestartStep[]; browserUrl?: string }
type Answered = { steps: RestartStep[]; receipt?: string }
type Restarted = { generation: number; device: { id: string }; sessionsEnded: number }
type Listed = { id: string; publicKey: string; state: string }

export type RestartDeps = {
  call: typeof call
  open: (url: string) => unknown
  name: () => string
  newKey: typeof generateDeviceKey
  forget: typeof forgetDevice
  save: typeof saveDevice
  pending: typeof pendingKey
}

const live: RestartDeps = {
  call,
  open: openExternal,
  name: () => `${os.hostname()} (Desktop)`,
  newKey: generateDeviceKey,
  forget: forgetDevice,
  save: saveDevice,
  pending: pendingKey,
}

export function vaultRestart(deps: Partial<RestartDeps> = {}) {
  const d = { ...live, ...deps }
  let pending: { challengeId: string; receipt?: string } | null = null

  const available = async () =>
    (
      await d
        .call<{ vaultRestart?: number }>('GET', '/mexerica-vault/capabilities')
        .catch(() => null)
    )?.vaultRestart === 1
  const progress = (steps: RestartStep[], browser?: boolean): RestartProgress => ({
    steps,
    done: steps.length === 0 && Boolean(pending?.receipt),
    ...(browser ? { browser } : {}),
  })
  const current = () => {
    if (!pending) throw fail('Start confirming who you are again.')

    return pending
  }

  return {
    available,
    async notice(): Promise<RestartNotice | null> {
      if (!(await available())) return null

      return d.call<RestartNotice>('GET', '/vault/restart/notice')
    },
    async start(method: RestartMethod): Promise<RestartProgress> {
      const started = await d.call<Challenge>(
        'POST',
        '/vault/restart/challenge',
        { method },
        { retry: false },
      )

      pending = { challengeId: started.challengeId }
      if (started.browserUrl) await d.open(started.browserUrl)

      return progress(started.steps, Boolean(started.browserUrl))
    },
    async answer(answers: RestartAnswers): Promise<RestartProgress> {
      const at = current()
      const answered = await d.call<Answered>(
        'POST',
        '/vault/restart/challenge/answer',
        { challengeId: at.challengeId, ...answers },
        { retry: false },
      )

      if (answered.receipt) at.receipt = answered.receipt

      return progress(answered.steps)
    },
    async emailCode(): Promise<void> {
      await d.call(
        'POST',
        '/vault/restart/challenge/email-code',
        { challengeId: current().challengeId },
        { retry: false },
      )
    },
    async finish(endOtherSessions: boolean): Promise<RestartDone> {
      const { receipt } = current()

      if (!receipt) throw fail('Finish confirming who you are first.')
      const key = d.newKey()
      const privateKey = key.privateKey.toString('base64')
      const publicKey = key.publicKey.toString('base64')

      // Kept apart first: a lost answer is found again by this key, and the current one stays.
      await d.pending.save({ privateKey, publicKey })
      let done: Restarted

      try {
        done = await d.call<Restarted>(
          'POST',
          '/vault/restart',
          { receipt, device: { name: d.name(), publicKey }, endOtherSessions },
          { retry: false },
        )
      } catch (err) {
        // The server said no: nothing was made for that key. With no answer it may have been.
        if (atlasErrorInfo(err).code) await d.pending.clear()
        throw err
      }
      pending = null
      // Only now: the server holds the new device, and the earlier one is retired.
      await d.forget()
      await d.save({ deviceId: done.device.id, privateKey })
      await d.pending.clear()

      return { generation: done.generation, sessionsEnded: done.sessionsEnded }
    },
    /** A restart whose answer was lost: the device the server made for the kept key, found by it. */
    async recover(): Promise<boolean> {
      const kept = await d.pending.load()

      if (!kept || !(await available())) return false
      const { devices } = await d.call<{ devices: Listed[] }>('GET', '/vault/devices')
      const made = devices.find((x) => x.state === 'enrolled' && x.publicKey === kept.publicKey)

      if (!made) return false
      await d.forget()
      await d.save({ deviceId: made.id, privateKey: kept.privateKey })
      await d.pending.clear()

      return true
    },
    cancel() {
      pending = null
    },
  }
}

export function vaultRestartChannels(restart = vaultRestart()) {
  return {
    'vaultRestart:available': () => restart.available(),
    'vaultRestart:notice': () => restart.notice(),
    'vaultRestart:start': (_e: unknown, method: RestartMethod) => restart.start(method),
    'vaultRestart:answer': (_e: unknown, answers: RestartAnswers) => restart.answer(answers),
    'vaultRestart:emailCode': () => restart.emailCode(),
    'vaultRestart:finish': (_e: unknown, endOtherSessions: boolean) =>
      restart.finish(endOtherSessions),
    'vaultRestart:recover': () => restart.recover(),
    'vaultRestart:cancel': () => restart.cancel(),
  }
}
