import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage.ts'

import type { QuickQuestionConnection } from '../../../shared/mexerica/quick-question.ts'

const KEY = 'mexerica.quickQuestion.connection'

/** One thing to pick: a connection, with one of its models when it lists any. */
export type Choice = { value: string; label: string; runtimeId: string; model?: string }

export function choicesOf(connections: QuickQuestionConnection[]): Choice[] {
  return connections.flatMap(({ runtimeId, label, models }) =>
    (models.length ? models : [undefined]).map((model) => ({
      value: JSON.stringify([runtimeId, model ?? null]),
      label: model ? `${label} · ${model}` : label,
      runtimeId,
      model,
    })),
  )
}

/** The account's last pick while it is still offered, else the first one. */
export const chosen = (choices: Choice[], value: string | null) =>
  choices.find((choice) => choice.value === value) ?? choices[0]

export const readChoice = () => readAccountStorage(KEY)
export const writeChoice = (value: string) => writeAccountStorage(KEY, value)
