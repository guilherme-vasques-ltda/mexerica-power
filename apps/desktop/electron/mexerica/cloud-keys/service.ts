// Gives a project's keys to one cloud computer: this computer opens each item's key with its own and
// wraps it for that computer. The server gets copies it cannot open, and the window no key at all.
import { parseCloudKeys } from '../../../shared/mexerica/cloud-keys.ts'
import { call } from '../../atlas/client.ts'
import { t } from '../../main/i18n.ts'
import { wrap } from '../../vault/crypto.ts'
import { checkName, enrolledKey, fail, item, itemKey, loadDevice } from '../../vault/vault.ts'
import { passwordApi } from '../vault-password/api.ts'

import { cloudKeysAuto } from './auto.ts'
import { autoStore } from './store.ts'

import type { CloudKeysAuto, CloudKeysGiven } from '../../../shared/mexerica/cloud-keys.ts'
import type { Item } from '../../vault/vault.ts'
import type { Still } from '../vault-confirm.ts'

const live = {
  auto: cloudKeysAuto(autoStore(async () => (await loadDevice())?.deviceId)),
  api: passwordApi(),
  call,
  enrolledKey,
  item: item as (name: string) => Promise<Item & { updatedAt?: string }>,
}

const TEAM = /^[\w.:-]{1,128}$/u
const changed = () => fail(t('This request changed. Look at it again.'))

type Deps = typeof live & {
  /** The yes this computer asks for, with Touch ID or its password where there is one. */
  confirm: (sender: number, reason: string) => Promise<Still>
}

export function cloudKeys(deps: Partial<Deps> & Pick<Deps, 'confirm'>) {
  const d = { ...live, ...deps }

  /** `byItself`: only as far as the person allowed it here before, and with nothing asked now. */
  async function give(
    sender: number,
    teamId: string,
    value: unknown,
    byItself: boolean,
  ): Promise<CloudKeysGiven> {
    const ask = parseCloudKeys(value)

    if (!ask || typeof teamId !== 'string' || !TEAM.test(teamId)) throw changed()
    const userId = await d.api.userId()
    const still = byItself
      ? undefined
      : await d.confirm(
          sender,
          t('let Mexerica Cloud use {names}', {
            names: ask.items.map(({ name }) => name).join(', '),
          }),
        )
    const mine = await d.enrolledKey()
    const publicKey = Buffer.from(ask.publicKey, 'base64')
    const items = await Promise.all(
      ask.items.map(async ({ id, name, updatedAt }) => {
        const found = await d.item(checkName(name))

        if (found.updatedAt !== updatedAt) throw changed()

        return { id, updatedAt, wrapped: wrap(itemKey(name, found, mine), name, publicKey) }
      }),
    )
    // Last, so only what is really about to be given counts.
    const refused = byItself ? await d.auto.take(userId, ask) : null

    if (refused) return { given: false, reason: refused }
    const { cloudMachineId, askedAt } = ask

    await d.api.asHolder(async () => {
      const account = await still?.()

      // Another person may have signed in since.
      if ((await d.api.userId()) !== userId) throw changed()

      return d.call(
        'POST',
        `/teams/${encodeURIComponent(teamId)}/mexerica-cloud-work/keys`,
        { cloudMachineId, askedAt, publicKey: ask.publicKey, items },
        { retry: false, ...(account ? { account } : {}) },
      )
    })

    return { given: true }
  }

  return {
    give,
    auto: async (projectId: string): Promise<CloudKeysAuto> =>
      d.auto.read(await d.api.userId(), projectId),
    /** `names`: the keys the person sees as they turn it on; null turns it off. */
    setAuto: async (sender: number, projectId: string, names: string[] | null) => {
      const userId = await d.api.userId()

      if (names) {
        names.forEach(checkName)
        const still = await d.confirm(
          sender,
          t('release {names} without asking again', { names: names.join(', ') }),
        )

        await still()
      }

      return d.auto.set(userId, projectId, names)
    },
  }
}
