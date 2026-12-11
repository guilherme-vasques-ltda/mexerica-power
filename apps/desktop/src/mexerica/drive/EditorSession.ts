// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { changeDocument, createDocument, readDocument } from './client'
import {
  backUp,
  exportName,
  fields,
  openWork,
  personalCopy,
  receive,
  sameDraft,
  validDraft,
} from './EditorDraft'

import type { DriveAction, EditorProps } from './contract'
import type { Draft } from './EditorDraft'

type Pending = DriveAction['action'] | 'copy' | 'reload' | 'replace'
export type Session = ReturnType<typeof useEditor>

export function useEditor({ doc, teamId, wiki, onChange }: EditorProps, key?: string) {
  const [work, setWork] = useState(() => openWork(doc, key))
  const [previous, setPrevious] = useState(doc)
  const [pending, setPending] = useState<Pending | null>(null)
  const [closing, setClosing] = useState(false)
  const [failed, setFailed] = useState(false)
  const active = useRef(false)
  const running = useRef(false)
  const { head, draft, conflict } = work
  const editable = !wiki && head.canEdit && !head.archived
  const dirty = !sameDraft(draft, head)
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
      event.preventDefault()
    }

    window.addEventListener('beforeunload', warn)

    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, pending])

  function finish() {
    running.current = false
    if (active.current) setPending(null)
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
        toast.error(t('The document has changed. Check the latest version.'))
      } else {
        if (kind === 'edit') setFailed(true)
        toast.apiError(t('Could not update the document'), error, { fallback: t('Try again.') })
      }

      return false
    } finally {
      finish()
    }
  }

  function update(action: DriveAction, replace = false) {
    if (wiki || (conflict && !replace) || (dirty && action.action !== 'edit'))
      return Promise.resolve(false)

    return run(replace ? 'replace' : action.action, async () => {
      const result = await changeDocument(teamId, head.id, head.version, action)

      if (!active.current) return
      setFailed(false)
      setWork((current) => receive(current, result, draft))
      onChange(result)
    })
  }

  function save() {
    if (canSave) void update({ action: 'edit', ...fields(draft) })
  }

  const autoSave = useEffectEvent(save)

  useEffect(() => {
    if (head.scope !== 'personal' || !canSave || failed || closing) return
    const timer = window.setTimeout(() => autoSave(), 850)

    return () => window.clearTimeout(timer)
  }, [head.scope, canSave, failed, draft, closing])

  function reload() {
    return run('reload', async () => {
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
    failed,
    locked,
    pending,
    valid,
    canSave,
    save,
    update,
    reload,
    duplicate,
    download,
    discard,
    ready: !dirty && !pending && !conflict,
  }
}
