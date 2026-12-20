// A Berga step whose Task's run ends unexpectedly (an error or a timeout,
// never a cancel, a pause or a stop) shows as failed at once instead of
// running until the stall check (MEP-715). The request stays open: when the
// Task runs again the step is back to running; a Task that is never resumed
// ends as failed when its request reaches its deadline.
import { bergaRequests, isTerminal } from './dispatch-store'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { Collection } from 'mongodb'

export type RunEnd = 'cancelled' | 'timeout' | 'error'

export const RUN_CRASHED = 'run_crashed'

/** The step's failure in the request's language; English when it has no translation. */
const CRASH_REASON: Record<string, string> = {
  en: 'Failed: the Task’s run ended unexpectedly. It continues here if the Task is resumed.',
  'pt-BR':
    'Falhou: a execução da tarefa terminou de forma inesperada. Ela continua aqui se a tarefa for retomada.',
  es: 'Falló: la ejecución de la tarea terminó de forma inesperada. Continúa aquí si se reanuda la tarea.',
  fr: 'Échec : l’exécution de la tâche s’est arrêtée de façon inattendue. Elle reprend ici si la tâche est relancée.',
  id: 'Gagal: proses tugas berhenti secara tak terduga. Proses berlanjut di sini jika tugas dilanjutkan.',
  ja: '失敗: タスクの実行が予期せず終了しました。タスクを再開すると、ここから続きます。',
  ko: '실패: 작업 실행이 예기치 않게 종료되었습니다. 작업을 다시 시작하면 여기서 이어집니다.',
  th: 'ล้มเหลว: การทำงานของงานหยุดโดยไม่คาดคิด จะทำต่อที่นี่เมื่อกลับมาทำงานนั้นอีกครั้ง',
  'zh-CN': '失败：任务的运行意外结束。恢复该任务后会在此继续。',
  'zh-TW': '失敗：任務的執行意外結束。恢復該任務後會在此繼續。',
  'pt-PT':
    'Falhou: a execução da tarefa terminou de forma inesperada. Continua aqui se a tarefa for retomada.',
  'es-AR':
    'Falló: la ejecución de la tarea terminó de forma inesperada. Sigue acá si se retoma la tarea.',
  hi: 'विफल: टास्क का चलना अचानक रुक गया। टास्क फिर से शुरू करने पर यह यहीं से जारी रहेगा।',
  it: 'Non riuscito: l’esecuzione dell’attività si è interrotta in modo imprevisto. Riprende da qui se l’attività viene ripresa.',
  bn: 'ব্যর্থ: টাস্কের চলা হঠাৎ থেমে গেছে। টাস্ক আবার শুরু করলে এখান থেকেই চলবে।',
  ru: 'Ошибка: выполнение задачи неожиданно прервалось. Если задачу возобновить, она продолжится отсюда.',
  ur: 'ناکام: ٹاسک کا چلنا اچانک رک گیا۔ ٹاسک دوبارہ شروع کرنے پر یہ یہیں سے جاری رہے گا۔',
  gn: 'Ndoiporãi: tembiapo jeku’e opa ojeha’arõ’ỹre. Oku’éta ko’ápe tembiapo oñepyrũ jeýramo.',
  de: 'Fehlgeschlagen: Die Ausführung der Aufgabe endete unerwartet. Sie geht hier weiter, wenn die Aufgabe fortgesetzt wird.',
  pl: 'Niepowodzenie: wykonywanie zadania nieoczekiwanie się zakończyło. Będzie kontynuowane tutaj po wznowieniu zadania.',
  uk: 'Помилка: виконання завдання несподівано завершилося. Якщо завдання відновити, воно продовжиться звідси.',
}

export const crashReason = (locale: string | undefined) =>
  CRASH_REASON[locale ?? 'en'] ??
  CRASH_REASON[(locale ?? '').split('-')[0] ?? ''] ??
  CRASH_REASON.en!

export const isCrash = (end: RunEnd) => end === 'error' || end === 'timeout'

export const isCrashed = (step: Pick<StoredStep, 'status'> & { reasonCode?: string }) =>
  step.status === 'failed' && step.reasonCode === RUN_CRASHED

/** Terminal, except a crash that may still be resumed. */
export const isSettled = (step: Pick<StoredStep, 'status'> & { reasonCode?: string }) =>
  isTerminal(step.status) && !isCrashed(step)

type Requests = Pick<Collection<BergaRequestDoc>, 'updateOne'>
type CrashRequests = Pick<Collection<BergaRequestDoc>, 'updateOne' | 'findOne'>

/** Fails the running step of this Task in a running, unpaused, unstopped request. */
export async function markRunCrashed(
  task: { userId: string; teamId: string; sessionId: string },
  end: RunEnd,
  requests: CrashRequests = bergaRequests(),
  at = new Date(),
): Promise<boolean> {
  if (!isCrash(end)) return false
  const live = {
    status: 'running' as const,
    pausedAt: { $exists: false },
    stopRequestedAt: { $exists: false },
    steps: { $elemMatch: { sessionId: task.sessionId, status: 'running' } },
  }
  const doc = await requests.findOne(
    { userId: task.userId, teamId: task.teamId, ...live },
    { projection: { _id: 1, locale: 1 } },
  )

  if (!doc) return false
  const result = await requests.updateOne(
    { _id: doc._id, ...live },
    {
      $set: {
        'steps.$[step].status': 'failed',
        'steps.$[step].reasonCode': RUN_CRASHED,
        'steps.$[step].reason': crashReason(doc.locale),
        'steps.$[step].crashedAt': at,
        updatedAt: at,
      },
    },
    { arrayFilters: [{ 'step.sessionId': task.sessionId, 'step.status': 'running' }] },
  )

  return result.modifiedCount > 0
}

/** A crashed step waits as failed until its Task runs again; only the deadline ends it. */
export function crashedStepNext(
  step: StoredStep,
  state: { active: boolean; now: Date },
): 'none' | 'resume' | 'wait' {
  if (!isCrashed(step)) return 'none'

  return state.active ? 'resume' : 'wait'
}

const field = (step: Pick<StoredStep, 'index'>, name: string) => `steps.${step.index}.${name}`

/** The Task runs again: the step is running, as before the crash. */
export async function resumeCrashedStep(
  doc: Pick<BergaRequestDoc, '_id'>,
  step: StoredStep,
  requests: Requests = bergaRequests(),
  at = new Date(),
): Promise<boolean> {
  if (!step.crashedAt) return false
  const result = await requests.updateOne(
    {
      _id: doc._id,
      status: 'running',
      pausedAt: { $exists: false },
      stopRequestedAt: { $exists: false },
      deadlineAt: { $gt: at },
      [field(step, 'status')]: 'failed',
      [field(step, 'reasonCode')]: RUN_CRASHED,
      [field(step, 'sessionId')]: step.sessionId,
      [field(step, 'crashedAt')]: step.crashedAt,
    },
    {
      $set: { [field(step, 'status')]: 'running', updatedAt: at },
      $unset: {
        [field(step, 'reason')]: '',
        [field(step, 'reasonCode')]: '',
        [field(step, 'crashedAt')]: '',
        [field(step, 'finishedAt')]: '',
      },
    },
  )

  return result.modifiedCount > 0
}

/** The request reached its deadline with the Task never resumed: the failure is final. */
export async function settleCrashedStep(
  doc: Pick<BergaRequestDoc, '_id'>,
  step: StoredStep,
  requests: Requests = bergaRequests(),
  at = new Date(),
): Promise<boolean> {
  const result = await requests.updateOne(
    { _id: doc._id, [field(step, 'reasonCode')]: RUN_CRASHED },
    {
      $set: { [field(step, 'finishedAt')]: at, updatedAt: at },
      $unset: { [field(step, 'reasonCode')]: '' },
    },
  )

  return result.modifiedCount > 0
}
