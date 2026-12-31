import { useState } from 'react'

import { driveLinkFilterForFile, openDriveFile } from './capy-drive'
import { CapySaveDialog } from './PersonalCapySaveDialog'

import type { CapyFile, CapyFilePage, History, Scope } from './personal-capy-queries'
import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'

type Message = History['items'][number]
export type Delivery = { message: Message; file: CapyFile; page: CapyFilePage }

/** What this window already saved: only the Drive id, for one person, delivery and details. */
const saved = new Map<string, string>()

type Props = {
  scope: Scope
  target: CapyTarget
  captain: string
  items: Message[] | undefined
  /** Reads the conversation again, to show a file that changed. */
  reread: () => Promise<Message[] | undefined>
}

const fileIn = (items: Message[] | undefined, message: string, file: string) =>
  items?.find((item) => item.id === message)?.files?.find((item) => item.id === file)

export function useSavingCapyFile({ scope, target, captain, reread }: Props) {
  const [open, setOpen] = useState<Delivery>()
  const [, setSavedCount] = useState(0)
  const key = ({ message, file }: Pick<Delivery, 'message' | 'file'>) =>
    JSON.stringify([
      scope.userId,
      scope.teamId,
      target.revision,
      target.captain,
      message.id,
      file.id,
      file.name,
      file.size,
      file.version,
    ])

  return {
    savedId: (delivery: Delivery) => saved.get(key(delivery)),
    open: (delivery: Delivery) => {
      const id = saved.get(key(delivery))

      if (id) openDriveFile(scope.teamId, driveLinkFilterForFile(scope.userId, id))
      else setOpen(delivery)
    },
    dialog: open && (
      <CapySaveDialog
        scope={scope}
        target={target}
        captain={captain}
        delivery={open}
        reread={async () => fileIn(await reread(), open.message.id, open.file.id)}
        onSaved={(file, id) => {
          saved.set(key({ message: open.message, file }), id)
          if (saved.size > 256) saved.delete(saved.keys().next().value!)
          setSavedCount((count) => count + 1)
        }}
        onClose={() => setOpen(undefined)}
      />
    ),
  }
}

export type SavingCapyFile = ReturnType<typeof useSavingCapyFile>
