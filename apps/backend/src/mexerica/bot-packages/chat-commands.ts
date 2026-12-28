// A package command posted in a Bot's chat (MEP-1935). The post reaches the Bot fenced, as its owner
// wrote it, so what the command asks for goes beside it.
import { logError } from '@/lib/observability'

import { postedCommand } from './model'
import { mongoPackageStore } from './store'

import type { PackageOwner, PackageStore } from './store'

/** What each of the owner's posts asks for, by its index in the chat. A failure leaves the posts as they are. */
export async function postedCommands(
  owner: PackageOwner,
  posts: readonly { index: number; text: string }[],
  store: Pick<PackageStore, 'read'> = mongoPackageStore,
): Promise<Map<number, string>> {
  const slashed = posts.filter((post) => post.text.trimStart().startsWith('/'))

  if (slashed.length === 0) return new Map()
  try {
    const commands = (await store.read(owner))?.commands ?? []

    return new Map(
      slashed.flatMap(({ index, text }) => {
        const asked = postedCommand(text, commands)

        return asked ? [[index, asked] as const] : []
      }),
    )
  } catch (error) {
    logError('mexerica.bot_packages.chat_commands_unread', error, { session_id: owner.botId })

    return new Map()
  }
}
