// The card the person answers in the conversation before a Bot deletes a Todoist task, which has no
// undo. It asks even with Full Access, and only in a turn a person started, so someone is there.
import { AppError } from '@/lib/errors'

import { askChatCardOutcome, defaultAccessCardDeps } from '../computer-access/access-card'
import { COMMAND_CARD_WAIT_MS } from '../computer-access/command-approval'
import { savedLanguage } from '../push-copy'

import type { TurnPlace } from './place'
import type { CardOutcome } from '../computer-access/access-card'
import type { SupportedLanguage } from '../error-copy'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const QUESTION: Record<SupportedLanguage, string> = {
  en: 'Delete the task “{task}” from Todoist for good, with its subtasks',
  'pt-BR': 'Excluir de vez a tarefa “{task}” do Todoist, com as subtarefas',
  'pt-PT': 'Eliminar definitivamente a tarefa “{task}” do Todoist, com as subtarefas',
  es: 'Eliminar para siempre la tarea “{task}” de Todoist, con sus subtareas',
  'es-AR': 'Eliminar para siempre la tarea “{task}” de Todoist, con sus subtareas',
  fr: 'Supprimer définitivement la tâche « {task} » de Todoist, avec ses sous-tâches',
  it: 'Eliminare definitivamente l’attività “{task}” da Todoist, con le sottoattività',
  de: 'Die Aufgabe „{task}“ samt Unteraufgaben endgültig aus Todoist löschen',
  pl: 'Usuń na zawsze zadanie „{task}” z Todoist wraz z podzadaniami',
  ru: 'Навсегда удалить задачу «{task}» из Todoist вместе с подзадачами',
  uk: 'Назавжди видалити завдання «{task}» з Todoist разом із підзавданнями',
  hi: 'Todoist से कार्य “{task}” को उसके उप-कार्यों सहित हमेशा के लिए हटाएँ',
  bn: 'Todoist থেকে “{task}” কাজটি উপকাজসহ স্থায়ীভাবে মুছে ফেলুন',
  ur: 'Todoist سے کام “{task}” اس کے ذیلی کاموں سمیت ہمیشہ کے لیے حذف کریں',
  gn: 'Embogue Todoist-gui tembiapo “{task}” opa ára g̃uarã, hembiapo michĩvandi',
  id: 'Hapus permanen tugas “{task}” dari Todoist beserta subtugasnya',
  ja: 'Todoist のタスク「{task}」をサブタスクごと完全に削除',
  ko: 'Todoist에서 작업 “{task}”을(를) 하위 작업과 함께 영구 삭제',
  th: 'ลบงาน “{task}” พร้อมงานย่อยออกจาก Todoist อย่างถาวร',
  'zh-Hans': '从 Todoist 永久删除任务“{task}”及其子任务',
  'zh-Hant': '從 Todoist 永久刪除任務「{task}」及其子任務',
}

export type DeleteCard = (ctx: PreviewToolContext, title: string) => Promise<CardOutcome>

const MAX_TITLE = 300

export const askDeleteCard: DeleteCard = async (ctx, title) => {
  const language = (await savedLanguage(ctx.userId).catch(() => null)) ?? 'en'
  const task = title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE)}…` : title

  return askChatCardOutcome(
    ctx,
    {
      toolName: 'todoist_delete_task',
      line: QUESTION[language].replace('{task}', () => task),
      deviceId: 'todoist',
      access: 'command',
    },
    { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS },
  ).catch(() => 'rejected' as const)
}

/** Resolves only after a yes on the card. */
export async function confirmDelete(ctx: PreviewToolContext, title: string, card: DeleteCard) {
  const outcome = await card(ctx, title)

  if (outcome === 'approved') return
  throw new AppError(
    403,
    'todoist_not_approved',
    outcome === 'unanswered'
      ? 'Not deleted: nobody answered the approval in time. Tell the person to ask again when they are here, and do not ask again in this turn.'
      : 'Not deleted: the person did not approve it in the conversation.',
  )
}

/** Refuses a turn nobody is there to answer. */
export function requirePerson(place: TurnPlace) {
  if (place === 'chat') return
  throw new AppError(
    403,
    'todoist_person_needed',
    'A task is deleted only in a conversation the person started, never in an automation. Nothing was deleted.',
  )
}
