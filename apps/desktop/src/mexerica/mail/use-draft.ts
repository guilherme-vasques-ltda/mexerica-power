// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState, useSyncExternalStore } from 'react'

import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { mailClient } from './client'
import { createDraftSession } from './draft-session'
import { mailError } from './errors'
import { mailKeys } from './queries'

import type { MailScope } from './client'
import type { DraftStart } from './draft-fields'
import type { Draft } from '../../../shared/mexerica/mail-contract'

const AUTOSAVE_MS = 1200

export type ComposerStart = {
  accountId: string
  draft?: Draft
  prefill?: DraftStart
  note?: string
}

const saveFailed = (error: unknown) => mailError(t("Couldn't save the draft"), error)

/** A draft being written: saved a moment after the last key, and once more on closing. */
export function useDraft(
  scope: MailScope,
  start: ComposerStart,
  onFlush: (saving: Promise<unknown>) => void,
) {
  const [session] = useState(() => createDraftSession({ api: mailClient(scope), ...start }))
  const snapshot = useSyncExternalStore(session.subscribe, session.snapshot)
  const { fields, draft, done } = snapshot

  useEffect(() => {
    session.prepare().catch(saveFailed)
  }, [session])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (session.snapshot().dirty) session.save().catch(saveFailed)
    }, AUTOSAVE_MS)

    return () => clearTimeout(timer)
  }, [session, fields])
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: mailKeys.drafts(scope) })
  }, [scope, draft?.id, draft?.revision, draft?.state, done])
  useEffect(
    () => () => {
      onFlush(
        session
          .flush()
          .catch(saveFailed)
          .then(() => queryClient.invalidateQueries({ queryKey: mailKeys.drafts(scope) })),
      )
    },
    [session, scope, onFlush],
  )

  return { session, snapshot }
}
