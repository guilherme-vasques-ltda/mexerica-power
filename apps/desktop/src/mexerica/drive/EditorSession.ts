// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { accountLeft } from '../../app/accountStorage'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { useKeepsDesktopOpen } from '../desktop-updates/restartActivity'

import { changeDocument, createDocument, moveDocument, readDocument } from './client'
import {
  backedUp,
  backUp,
  exportName,
  fields,
  keptOnDisk,
  openWork,
  personalCopy,
  receive,
  sameDraft,
  validDraft,
} from './EditorDraft'
import { signedOut } from './leftDrafts'
import { offerJoin } from './mergeDraft'

import type { DriveAction, EditorProps } from './contract'
import type { Draft } from './EditorDraft'

type Pending = DriveAction['action'] | 'copy' | 'reload' | 'replace' | 'move' | 'join'
export type Session = ReturnType<typeof useEditor>

export function useEditor({ doc, teamId, wiki, onChange }: EditorProps, key?: string) {
  const [work, setWork] = useState(() => openWork(doc, key))
  const [previous, setPrevious] = useState(doc)
  const [pending, setPending] = useState<Pending | null>(null)
  const [closing, setClosing] = useState(false)
  const [failed, setFailed] = useState(false)
  const [manageConflict, setManageConflict] = useState(0)
  const active = useRef(false)
  const running = useRef(false)
  // The "document changed" toast still on screen, gone once the person has the latest version.
  const changedToast = useRef<string | undefined>(undefined)
  const { head, draft, conflict } = work
  const editable = !wiki && head.canEdit && !head.archived
  const dirty = !sameDraft(draft, head)

  useKeepsDesktopOpen(dirty || pending !== null)
  const valid = validDraft(draft)
  const canSave = editable && dirty && valid && !pending && !conflict
  const locked = Boolean(pending && pending !== 'edit')

  if (previous !== doc) {
    setPrevious(doc)
    setWork(receive(work, doc))
  }

  useLayoutEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])

  useLayoutEffect(() => {
    if (key && !wiki && (editable || dirty)) backUp(key, work)
  }, [key, work, wiki, editable, dirty])

  useEffect(() => {
    if (!dirty && !pending) return
    const warn = (event: BeforeUnloadEvent) => {
      // Kept for who typed it, it is back when they open the document again.
      // Signing out let go of it: only then, or kept for who typed it, does the page just close.
      if (signedOut()) return
      if (key && (accountLeft() ? backedUp(key) : keptOnDisk(key))) return
      event.preventDefault()
      toast.info(t('Unsaved changes'), t('Save or discard the pending changes, then try again.'))
    }

    window.addEventListener('beforeunload', warn)

    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, pending, key])

  function finish() {
    running.current = false
    if (active.current) setPending(null)
  }

  function closeChangedToast() {
    if (changedToast.current) toast.close(changedToast.current)
    changedToast.current = undefined
  }

  async function run(kind: Pending, task: () => Promise<void>) {
    if (running.current) return false
    running.current = true
    setPending(kind)
    try {
      await task()

      return active.current
    } catch (error) {
      if (!active.current) return false
      if (typeof error === 'object' && error && 'status' in error && error.status === 409) {
        setWork((current) => ({ ...current, conflict: true }))
        changedToast.current = toast.error(t('The document has changed. Check the latest version.'))
        if (
          ['share', 'archive', 'restore', 'publish', 'unpublish', 'move', 'join'].includes(kind)
        ) {
          // Invalidate open management dialogs even if the reload fails or returns the same head.
          setManageConflict((value) => value + 1)
          try {
            const result = await readDocument(teamId, head.id)

            if (active.current) {
              setWork((current) => receive(current, result))
              onChange(result)
              // The open comparison already shows what arrived; the toast would cover it.
              if (kind === 'join') closeChangedToast()
            }
          } catch (reloadError) {
            if (active.current)
              toast.apiError(t('Could not open this document.'), reloadError, {
                fallback: t('Try again.'),
              })
          }
        }
      } else {
        if (kind === 'edit' || kind === 'join') setFailed(true)
        toast.apiError(t('Could not update the document'), error, { fallback: t('Try again.') })
      }

      return false
    } finally {
      finish()
    }
  }

  function update(action: DriveAction, replace = false, as?: Pending) {
    if (
      wiki ||
      (conflict && !replace) ||
      (dirty && action.action !== 'edit') ||
      ('expectedSequence' in action && action.expectedSequence !== head.sequence)
    )
      return Promise.resolve(false)

    return run(as ?? (replace ? 'replace' : action.action), async () => {
      const change =
        action.action === 'edit' ? { ...action, folder: action.folder.normalize('NFC') } : action
      const response = await changeDocument(teamId, head.id, head.version, change)

      // Metadata-only patches preserve the exact revision the editor already has.
      if (
        !('content' in response) &&
        (change.action === 'edit' || response.id !== head.id || response.version !== head.version)
      )
        throw new Error('Invalid document revision')
      const result = { content: head.content, ...response }

      if (!active.current) return
      setFailed(false)
      if (replace) closeChangedToast()
      setWork((current) => receive(current, result, draft))
      onChange(result)
    })
  }

  function save(automatic = false) {
    if (canSave)
      void update({
        action: 'edit',
        ...fields(draft),
        ...(automatic ? { automatic: true } : {}),
      })
  }

  const autoSave = useEffectEvent(() => save(true))

  useEffect(() => {
    if (head.scope !== 'personal' || !canSave || failed || closing) return
    const timer = window.setTimeout(() => autoSave(), 850)

    return () => window.clearTimeout(timer)
  }, [head.scope, canSave, failed, draft, closing])

  /** Saves both edits together; the server still refuses it if the version moved again. */
  function join() {
    const merged = offerJoin(work.base, draft, head, editable)?.merged

    if (!conflict || !merged) return Promise.resolve(false)

    return update({ action: 'edit', ...merged }, true, 'join')
  }

  function reload() {
    return run('reload', async () => {
      const result = await readDocument(teamId, head.id)

      if (!active.current) return
      closeChangedToast()
      setWork((current) => receive(current, result))
      onChange(result)
    })
  }

  /** Moves the files to the payer's place, or with `confirm` drops the old copies a move left. */
  function move(confirm = false) {
    const sequence = head.sequence

    if (wiki || dirty || conflict || sequence === undefined) return Promise.resolve(false)

    return run('move', async () => {
      await moveDocument(teamId, head.id, sequence, confirm)
      const result = await readDocument(teamId, head.id)

      if (!active.current) return
      setWork((current) => receive(current, result))
      onChange(result)
    })
  }

  function duplicate() {
    void run('copy', async () => {
      const copy = await createDocument(
        teamId,
        personalCopy(draft, t('Copy of {title}', { title: draft.title.trim() })),
      )

      if (active.current) onChange(copy)
    })
  }

  async function download() {
    try {
      await api.saveTextFile(exportName(draft.title), draft.content)
    } catch {
      toast.error(t('Could not export Markdown'))
    }
  }

  function edit(value: Partial<Draft>) {
    if (!editable || locked) return
    setFailed(false)
    setWork((current) => ({ ...current, draft: { ...current.draft, ...value } }))
  }

  function discard() {
    if (key) backUp(key, openWork(head))
    setWork(openWork(head))
    setFailed(false)
  }

  return {
    head,
    setClosing,
    draft,
    edit,
    editable,
    dirty,
    conflict,
    base: work.base,
    join,
    manageConflict,
    failed,
    locked,
    pending,
    valid,
    canSave,
    save: () => save(),
    update,
    reload,
    move,
    duplicate,
    download,
    discard,
    ready: !dirty && !pending && !conflict,
  }
}
