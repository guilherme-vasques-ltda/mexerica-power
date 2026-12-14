// Starting the Vault again after losing every device in it (MEP-539), when the server announces
// `vaultRestart: 1`. The person confirms who they are again in this sign-in (password, a social
// sign-in in the system browser, a mailed code, the second factor); the challenge and its receipt
// stay in this process. The new device's key is made here and replaces the old one only once the
// server took it. Nothing here runs against a server that does not announce it.
import os from 'node:os'

import { call } from '../atlas/client.ts'
import { openExternal } from '../main/open-external.ts'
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

export type RestartDeps = {
  call: typeof call
  open: (url: string) => unknown
  name: () => string
  newKey: typeof generateDeviceKey
  forget: typeof forgetDevice
  save: typeof saveDevice
}

const live: RestartDeps = {
  call,
  open: openExternal,
  name: () => `${os.hostname()} (Desktop)`,
  newKey: generateDeviceKey,
  forget: forgetDevice,
  save: saveDevice,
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
      const done = await d.call<Restarted>(
        'POST',
        '/vault/restart',
        {
          receipt,
          device: { name: d.name(), publicKey: key.publicKey.toString('base64') },
          endOtherSessions,
        },
        { retry: false },
      )

      pending = null
      // Only now: the server holds the new device, and the earlier one is retired.
      await d.forget()
      await d.save({ deviceId: done.device.id, privateKey: key.privateKey.toString('base64') })

      return { generation: done.generation, sessionsEnded: done.sessionsEnded }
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
    'vaultRestart:cancel': () => restart.cancel(),
  }
}
