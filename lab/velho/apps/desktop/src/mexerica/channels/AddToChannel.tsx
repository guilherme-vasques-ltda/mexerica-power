import { Loader2 } from 'lucide-react'
import { useEffect, useEffectEvent, useRef } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { MemberPicker } from './MemberPicker'
import { PickedNotice } from './PickedNotice'

import type { Pickable } from '../../components/agent/PersonFace'

/** Puts more Agents and people in a channel. */
export function AddToChannel({
  teamId,
  title,
  members,
  retryMembers,
  invitable,
  picked,
  pending,
  togglePicked,
  invite,
  added,
  onOpenChange,
  onClose,
}: {
  teamId: string
  title: string
  members: Pickable[] | null
  retryMembers?: () => void
  invitable: Pickable[]
  picked: Pickable[]
  pending: string | null
  togglePicked: (member: Pickable) => void
  invite: () => void
  /** Set once they are in. */
  added: Pickable[] | null
  onOpenChange: (open: boolean) => void
  onClose: () => void
}) {
  const busy = pending !== null
  // Opening reads who can come in; once they are in, there is nothing left to do here.
  const opened = useEffectEvent(() => onOpenChange(true))
  const done = useEffectEvent(onClose)
  const earlier = useRef(added)

  useEffect(() => {
    opened()
  }, [])
  useEffect(() => {
    if (added && added !== earlier.current) done()
  }, [added])

  return (
    <Modal
      open
      title={t('Add to #{name}', { name: title })}
      appearance="prompt"
      width={480}
      onClose={busy ? undefined : onClose}
    >
      <form
        className="flex flex-col gap-4 px-5 pb-5"
        onSubmit={(event) => {
          event.preventDefault()
          if (picked.length > 0 && !busy) invite()
        }}
      >
        <MemberPicker
          {...{ teamId, members, retryMembers, invitable, picked }}
          label={{ text: t('Search Agents and people'), hidden: true }}
          disabled={busy}
          onToggle={togglePicked}
        />
        <PickedNotice picked={picked} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={busy || picked.length === 0}>
            {busy && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
            {busy
              ? t('Adding…')
              : picked.length > 0
                ? t('Add {count}', { count: picked.length })
                : t('Add')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
