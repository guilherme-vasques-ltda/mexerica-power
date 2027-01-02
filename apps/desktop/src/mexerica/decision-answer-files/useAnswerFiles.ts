// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { ANSWER_FILE_LIMIT, chooseAnswerFilePaths, expires, newFile, ready } from './answerFile'
import {
  carryMatchingFiles,
  draftKey,
  followFiles,
  forgetOlderFiles,
  interruptDraftUploads,
  savedDraft,
  touchDraft,
} from './drafts.ts'
import { orderAnswerFiles } from './photoText.ts'

import { api } from '../../api'
import { isImageAttachmentPath } from '../../components/agent/panel/attachments'
import { clipboardFiles, saveClipboardFiles } from '../../components/agent/panel/composerClipboard'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { attachHere } from '../computer/attachHere'

import type { AnswerFile, AnswerFilesPlace } from './answerFile'
import type { AnswerFilesDraft } from './drafts.ts'
import type { AttachmentProgress } from '../files/attachment-upload'
import type { DecisionAnswer } from '../../api/agent-chat-types'
import type {
  DecisionQuestion,
  QuestionState,
} from '../../components/agent/panel/decisionFormModel'

export type { AnswerFile, AnswerFilesPlace } from './answerFile'

/** A ready file belongs to the specific question and revision that opened its upload. */
export function useAnswerFiles(place?: AnswerFilesPlace, questions?: readonly DecisionQuestion[]) {
  const userId = useCurrentUser()?.id
  const key = draftKey(place, userId)
  const restore = () => {
    const files = savedDraft(key) ?? []

    return { key, files, restored: files.length > 0, place, questions }
  }
  const [draft, setDraft] = useState<AnswerFilesDraft>(restore)
  const [now, setNow] = useState(Date.now)
  const current = draft.key === key ? draft : carryMatchingFiles(restore(), draft, userId)

  if (draft.key !== key) setDraft(current)
  const { files, restored } = current
  const state = useRef<AnswerFilesDraft>(current)
  const lifetime = useRef<symbol>(undefined)
  const active = useRef(new Set<string>())
  const [preparing, setPreparing] = useState<readonly { key: string; index: number }[]>([])
  const nextExpiry = Math.min(...files.map(expires).filter((at) => at > now))

  state.current = current

  useLayoutEffect(() => {
    lifetime.current = key ? Symbol('answer file editor') : undefined
    if (place && current.carried && savedDraft(key) === undefined)
      touchDraft(key, place, current.files)
    if (place) forgetOlderFiles(place)
    const files = () => state.current.files
    const unfollow = followFiles(key, files, (next) => {
      for (const id of active.current)
        if (!next.some((file) => file.transferId === id)) active.current.delete(id)
      state.current = { key, files: next, restored: false, place, questions }
      setDraft(state.current)
    })

    return () => {
      unfollow()
      lifetime.current = undefined
      interruptDraftUploads(key, active.current)
    }
  }, [key])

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
        files.map((file) => (file.transferId === uploadId ? { ...file, progress: percent } : file)),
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
    const next = { key, files: update(state.current.files), restored: false, place, questions }

    state.current = next
    if (place) touchDraft(key, place, next.files)
    setDraft(next)
  }

  function remove(id: string) {
    const file = state.current.files.find((item) => item.id === id)

    if (!file || state.current.key !== key) return
    active.current.delete(file.transferId)
    cancel(file.transferId)
    change((list) => list.filter((file) => file.id !== id))
  }

  async function upload(file: AnswerFile) {
    if (!place || !userId || !key) return
    active.current.add(file.transferId)
    try {
      const scope = await window.api.mexericaAttachmentScope(userId)

      if (state.current.key !== key || !active.current.has(file.transferId)) return
      const reference = await window.api.mexericaUploadAttachment({
        uploadId: file.transferId,
        teamId: place.teamId,
        sessionId: place.sessionId,
        userId,
        scope,
        path: file.path,
        answer: { requestId: place.requestId, revision: place.revision, index: file.index },
      })

      if (active.current.has(file.transferId))
        change((list) =>
          list.map((item) =>
            item.transferId === file.transferId ? { ...item, state: 'ready', reference } : item,
          ),
        )
    } catch (error) {
      if (active.current.has(file.transferId)) {
        change((list) =>
          list.map((item) =>
            item.transferId === file.transferId ? { ...item, state: 'failed' } : item,
          ),
        )
        toast.apiError(t('Upload failed'), error, {
          fallback: t('Check your connection and try again.'),
        })
      }
    } finally {
      active.current.delete(file.transferId)
    }
  }

  function add(index: number, paths: string[], inline = false) {
    if (!key || state.current.key !== key) return []
    const selected = chooseAnswerFilePaths(state.current.files, index, paths)

    if (selected.overflow)
      toast.info(t('A reply can have up to {count} files.', { count: ANSWER_FILE_LIMIT }))
    const next = selected.paths.map((path) => newFile(index, path, inline))

    if (!next.length) return []

    change((list) => [...list, ...next])
    for (const file of next) void upload(file)

    return next
  }

  function replace(file: AnswerFile, path: string) {
    const sameAttempt = state.current.files.some((item) => item.transferId === file.transferId)

    if (state.current.key !== key || !sameAttempt) return
    active.current.delete(file.transferId)
    cancel(file.transferId)
    const next = { ...newFile(file.index, path, file.inline), id: file.id }

    change((list) => list.map((item) => (item.id === file.id ? next : item)))
    void upload(next)
  }

  async function choose(index: number, replaceId?: string) {
    const opened = lifetime.current
    const file = state.current.files.find((item) => item.id === replaceId)

    if (!opened || !window.api?.mexericaUploadAttachment || !attachHere()) return
    try {
      const paths = await api.selectLocalFile()

      if (!paths.length || lifetime.current !== opened) return
      if (!replaceId) {
        add(index, paths)

        return
      }
      if (!file || !state.current.files.some((item) => item.transferId === file.transferId)) return
      if (file.inline && (paths.length !== 1 || !isImageAttachmentPath(paths[0]!))) {
        toast.error(t('Could not attach files'))

        return
      }
      replace(file, paths[0]!)
    } catch (error) {
      if (lifetime.current === opened) toast.apiError(t('Could not open file picker'), error)
    }
  }

  function paste(index: number, clipboard: DataTransfer, stillEditing: () => boolean) {
    if (!key || !window.api?.mexericaUploadAttachment) return
    const images = clipboardFiles(clipboard).filter((file) => file.type.startsWith('image/'))

    if (!images.length || !attachHere()) return
    const preparation = { key, index }

    setPreparing((pending) => [...pending, preparation])

    return saveClipboardFiles(images)
      .then(
        (paths) => (stillEditing() ? add(index, paths, true) : []),
        (error: unknown) => {
          if (stillEditing()) toast.apiError(t('Could not attach files'), error)

          return []
        },
      )
      .finally(() => setPreparing((pending) => pending.filter((item) => item !== preparation)))
  }

  function missing(index: number) {
    return (
      preparing.some((item) => item.key === key && item.index === index) ||
      files.some((file) => file.index === index && !ready(file, now))
    )
  }

  function isAnswered(index: number) {
    return files.some((file) => file.index === index && ready(file, now)) && !missing(index)
  }

  function withFiles(
    answer: DecisionAnswer,
    states: readonly QuestionState[],
    questions: readonly DecisionQuestion[],
  ): DecisionAnswer | undefined {
    if (preparing.some((item) => item.key === key)) return undefined
    if (!key || !place) return answer
    const sentAt = Date.now()

    if (files.some((file) => !ready(file, sentAt))) return undefined
    const perQuestion = states.map(({ other, words, picked }, index) => {
      const { text, ordered } = orderAnswerFiles(
        words,
        files.filter((file) => file.index === index),
      )
      const attachments = ordered.map((file) => file.reference!.groupId)

      return other || !questions[index]?.options.length
        ? { ...(text ? { text } : {}), ...(attachments.length ? { attachments } : {}) }
        : { choices: picked }
    })

    return perQuestion.length === 1 ? perQuestion[0] : { questions: perQuestion }
  }

  return {
    available: !!key && typeof window.api?.mexericaUploadAttachment === 'function',
    expired: (file: AnswerFile) => file.state === 'ready' && !ready(file, now),
    files,
    restored,
    carried: current.carried ? files.map((file) => file.index) : undefined,
    total: files.length,
    limit: ANSWER_FILE_LIMIT,
    choose,
    paste,
    remove,
    discard: () => {
      for (const file of files) remove(file.id)
      if (lifetime.current) lifetime.current = Symbol('answer file editor')
    },
    retry: (file: AnswerFile) => replace(file, file.path),
    isAnswered,
    missing,
    withFiles,
    holdForSend: () => {
      if (files.length) change((list) => list.map((file) => ({ ...file, submitted: true })))
    },
  }
}

export type AnswerFiles = ReturnType<typeof useAnswerFiles>
