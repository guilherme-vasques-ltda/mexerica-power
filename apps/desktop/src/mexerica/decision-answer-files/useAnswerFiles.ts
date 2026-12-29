// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { accountScoped } from '../../app/accountStorage'
import { clipboardFiles, saveClipboardFiles } from '../../components/agent/panel/composerClipboard'
import { fileNameFromPath } from '../../components/agent/panel/textUtils'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import type { AttachmentProgress, AttachmentReference } from '../files/attachment-upload'
import type { DecisionAnswer } from '../../api/agent-chat-types'
import type {
  DecisionQuestion,
  QuestionState,
} from '../../components/agent/panel/decisionFormModel'
import type { ClipboardEvent } from 'react'

export type AnswerFilesPlace = {
  teamId: string
  sessionId: string
  requestId: string
  revision: number
}
type AnswerFile = {
  index: number
  id: string
  name: string
  path: string
  progress: number
  state: 'uploading' | 'ready' | 'failed'
  reference?: AttachmentReference
}
type Draft = { key: string; files: AnswerFile[] }

const MAX_FILES = 20
// Only a form that has been sent and refused needs to recover files after it unmounts.
const sentDrafts = new Map<string, { place: AnswerFilesPlace; files: AnswerFile[] }>()

function touchDraft(key: string, place: AnswerFilesPlace, files: AnswerFile[]) {
  sentDrafts.delete(key)
  sentDrafts.set(key, { place, files })
  if (sentDrafts.size > 20) sentDrafts.delete(sentDrafts.keys().next().value!)
}

export function clearAnswerFiles(place: { teamId?: string; sessionId: string; requestId: string }) {
  for (const [key, entry] of sentDrafts) {
    const { teamId, sessionId, requestId } = entry.place

    if (place.teamId === teamId && place.sessionId === sessionId && place.requestId === requestId)
      sentDrafts.delete(key)
  }
}

const expires = (file: AnswerFile) => Date.parse(file.reference?.expiresAt ?? '')
const ready = (file: AnswerFile, now: number) => file.state === 'ready' && expires(file) > now

/** A ready file belongs to the specific question and revision that opened its upload. */
export function useAnswerFiles(place?: AnswerFilesPlace) {
  const userId = useCurrentUser()?.id
  const key =
    place && userId
      ? accountScoped(
          JSON.stringify([userId, place.teamId, place.sessionId, place.requestId, place.revision]),
        )
      : ''
  const [draft, setDraft] = useState<Draft>(() => ({
    key,
    files: sentDrafts.get(key)?.files ?? [],
  }))
  const [now, setNow] = useState(Date.now)
  const files = draft.key === key ? draft.files : (sentDrafts.get(key)?.files ?? [])
  const state = useRef<Draft>({ key, files })
  const active = useRef(new Set<string>())
  const nextExpiry = Math.min(...files.map(expires).filter((at) => at > now))

  state.current = { key, files }

  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, nextExpiry - Date.now()))

    return () => clearTimeout(timer)
  }, [nextExpiry])

  const cancel = (id: string) => void window.api.mexericaCancelAttachment(id).catch(() => {})

  useEffect(() => {
    if (!key || !window.api?.onMexericaAttachmentProgress) return
    const unsubscribe = window.api.onMexericaAttachmentProgress((value) => {
      const { uploadId, percent } = value as AttachmentProgress

      if (state.current.key !== key || !active.current.has(uploadId)) return
      change((files) =>
        files.map((file) => (file.id === uploadId ? { ...file, progress: percent } : file)),
      )
    })

    return () => {
      unsubscribe()
      for (const id of active.current.keys()) cancel(id)
      active.current.clear()
    }
  }, [key])

  function change(update: (files: readonly AnswerFile[]) => AnswerFile[]) {
    if (state.current.key !== key) return
    const next = { key, files: update(state.current.files) }

    state.current = next
    if (place && sentDrafts.has(key)) touchDraft(key, place, next.files)
    setDraft(next)
  }

  function remove(id: string) {
    active.current.delete(id)
    cancel(id)
    change((list) => list.filter((file) => file.id !== id))
  }

  async function upload(file: AnswerFile) {
    if (!place || !userId || !key) return
    active.current.add(file.id)
    try {
      const scope = await window.api.mexericaAttachmentScope(userId)

      if (state.current.key !== key || !active.current.has(file.id)) return
      const reference = await window.api.mexericaUploadAttachment({
        uploadId: file.id,
        teamId: place.teamId,
        sessionId: place.sessionId,
        userId,
        scope,
        path: file.path,
        answer: { requestId: place.requestId, revision: place.revision, index: file.index },
      })

      if (active.current.has(file.id))
        change((list) =>
          list.map((item) => (item.id === file.id ? { ...item, state: 'ready', reference } : item)),
        )
    } catch (error) {
      if (active.current.has(file.id)) {
        change((list) =>
          list.map((item) => (item.id === file.id ? { ...item, state: 'failed' } : item)),
        )
        toast.apiError(t('Upload failed'), error, {
          fallback: t('Check your connection and try again.'),
        })
      }
    } finally {
      active.current.delete(file.id)
    }
  }

  function add(index: number, paths: string[]) {
    if (!key || state.current.key !== key) return
    const existing = state.current.files
    const next: AnswerFile[] = [...new Set(paths)]
      .filter((path) => !existing.some((file) => file.index === index && file.path === path))
      .slice(0, MAX_FILES - existing.length)
      .map((path) => ({
        index,
        id: crypto.randomUUID(),
        name: fileNameFromPath(path),
        path,
        state: 'uploading',
        progress: 0,
      }))

    change((list) => [...list, ...next])
    for (const file of next) void upload(file)
  }

  async function choose(index: number, replaceId?: string) {
    if (!key || !window.api?.mexericaUploadAttachment) return
    try {
      const paths = await api.selectLocalFile()

      if (!paths.length || state.current.key !== key) return
      if (replaceId) remove(replaceId)
      add(index, paths)
    } catch (error) {
      toast.apiError(t('Could not open file picker'), error)
    }
  }

  function paste(index: number, event: ClipboardEvent) {
    if (!key || !window.api?.mexericaUploadAttachment) return
    const images = clipboardFiles(event.clipboardData).filter((file) =>
      file.type.startsWith('image/'),
    )

    if (!images.length) return
    event.preventDefault()
    event.stopPropagation()
    void saveClipboardFiles(images).then(
      (paths) => add(index, paths),
      (error: unknown) => toast.apiError(t('Could not attach files'), error),
    )
  }

  function missing(index: number) {
    return files.some((file) => file.index === index && !ready(file, now))
  }

  function isAnswered(index: number) {
    return files.some((file) => file.index === index && ready(file, now)) && !missing(index)
  }

  function withFiles(
    answer: DecisionAnswer,
    states: readonly QuestionState[],
    questions: readonly DecisionQuestion[],
  ) {
    if (!key || !place || !files.length) return answer
    const sentAt = Date.now()

    if (files.some((file) => !ready(file, sentAt))) return undefined
    const perQuestion = states.map(({ other, words, picked }, index) => {
      const attachments = files
        .filter((file) => file.index === index)
        .map((file) => file.reference!.groupId)
      const text = words.trim()

      return other || !questions[index]?.options.length
        ? { ...(text ? { text } : {}), ...(attachments.length ? { attachments } : {}) }
        : { choices: picked }
    })

    touchDraft(key, place, files)

    return perQuestion.length === 1 ? perQuestion[0] : { questions: perQuestion }
  }

  return {
    available: !!key && typeof window.api?.mexericaUploadAttachment === 'function',
    expired: (file: AnswerFile) => file.state === 'ready' && expires(file) <= now,
    files,
    total: files.length,
    limit: MAX_FILES,
    choose,
    paste,
    remove,
    retry: (file: AnswerFile) => {
      remove(file.id)
      add(file.index, [file.path])
    },
    isAnswered,
    missing,
    withFiles,
  }
}

export type AnswerFiles = ReturnType<typeof useAnswerFiles>
