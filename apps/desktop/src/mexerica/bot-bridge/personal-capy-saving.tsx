import { useEffect, useRef, useState } from 'react'

import { request } from '../drive/client'
import { parseFile } from '../files/contract'

import { driveLinkFilterForFile, openDriveFile } from './capy-drive'
import { CapySaveDialog } from './PersonalCapySaveDialog'

import type { CapyFile, CapyFilePage, History, Scope } from './personal-capy-queries'
import type { CapyTarget } from '../../../shared/mexerica/personal-capy-contract'

type Message = History['items'][number]
export type Delivery = { message: Message; file: CapyFile; page: CapyFilePage }

/** What this window already saved: only the Drive id, for one person, delivery and details. */
const saved = new Map<string, string>()

/** True only when the Drive itself says so: no answer at all is not "gone". */
async function copyGone(teamId: string, id: string) {
  try {
    const op = { kind: 'fileInfo', target: { scope: 'personal' }, id } as const

    return Boolean(parseFile(await request(teamId, op))?.trashedAt)
  } catch (error) {
    return (error as { status?: number }).status === 404
  }
}

/** A check shorter than this shows nothing. */
const SLOW_MS = 300

type Props = {
  scope: Scope
  target: CapyTarget
  captain: string
  /** The conversation can no longer be read: nothing new is saved from it. */
  lost: boolean
  /** Reads the conversation again, so its rows show a file that changed. */
  refresh: () => void
}

export function useSavingCapyFile({ scope, target, captain, lost, refresh }: Props) {
  const [open, setOpen] = useState<Delivery>()
  const [, setSavedCount] = useState(0)
  const checking = useRef(false)
  const [slow, setSlow] = useState<string>()
  const who = JSON.stringify([scope.userId, scope.teamId, scope.epoch, scope.connectionVersion])
  /** Who is on screen now; empty once it is gone. */
  const shown = useRef(who)

  useEffect(() => {
    shown.current = who

    return () => {
      shown.current = ''
    }
  }, [who])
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
      file.mark,
    ])

  if (lost && open) setOpen(undefined)

  return {
    lost,
    savedId: (delivery: Delivery) => saved.get(key(delivery)),
    opening: (delivery: Delivery) => slow === key(delivery),
    open: async (delivery: Delivery) => {
      const at = key(delivery)
      const id = saved.get(at)

      if (!id) return setOpen(delivery)
      if (checking.current) return
      checking.current = true
      const timer = setTimeout(() => setSlow(at), SLOW_MS)
      const gone = await copyGone(scope.teamId, id)

      clearTimeout(timer)
      setSlow(undefined)
      checking.current = false
      // Left the screen, the account or the team meanwhile: nothing opens.
      if (shown.current !== who) return
      if (!gone) return openDriveFile(scope.teamId, driveLinkFilterForFile(scope.userId, id))
      saved.delete(at)
      setSavedCount((count) => count + 1)
      setOpen(delivery)
    },
    dialog: open && (
      <CapySaveDialog
        scope={scope}
        target={target}
        captain={captain}
        delivery={open}
        refresh={refresh}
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
