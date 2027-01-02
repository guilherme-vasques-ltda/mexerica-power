// The model chips the composer offers when typing @, and the structured preference
// they send with the turn. Never the conversation's own model.
import { t } from '../../i18n/index.ts'

import { mentionMatches } from './query.ts'

import type { AgentMessageModelHint } from '../../api/mention-types'

export type MentionModel = {
  value: string
  label: string
  provider: string
  runtimeId?: string
  reviewerComputer?: string
  required?: true
}

export const MODEL_HINT_ATTR = 'data-model-hint'
export const MODEL_HINT_LABEL_ATTR = 'data-model-label'
export const MODEL_HINT_RUNTIME_ATTR = 'data-model-runtime'
export const REQUIRED_REVIEWER_ATTR = 'data-required-reviewer'

/** The clean `@Name` chip; its model travels in data attributes, not in the text. */
export function modelChip(model: MentionModel): HTMLElement {
  const chip = document.createElement('span')

  chip.contentEditable = 'false'
  chip.setAttribute(MODEL_HINT_ATTR, model.value)
  chip.setAttribute(MODEL_HINT_LABEL_ATTR, model.label)
  if (model.runtimeId) chip.setAttribute(MODEL_HINT_RUNTIME_ATTR, model.runtimeId)
  chip.className = 'rounded px-0.5 font-medium text-primary bg-state-selected'
  if (model.required) {
    chip.setAttribute(REQUIRED_REVIEWER_ATTR, '')
    chip.classList.add('underline')
    chip.title = t('Use only this model for one review step')
  }
  chip.textContent = `@${model.label}`

  return chip
}

/** The model hint of the chip still in the editor, when the sent text carries its name. */
export function mentionedModelHint(
  el: HTMLElement | null,
  sentText?: string,
): AgentMessageModelHint | undefined {
  const chip =
    typeof el?.querySelector === 'function'
      ? el.querySelector<HTMLElement>(`[${MODEL_HINT_ATTR}]`)
      : null
  const model = chip?.getAttribute(MODEL_HINT_ATTR)
  const label = chip?.getAttribute(MODEL_HINT_LABEL_ATTR) ?? undefined
  const runtimeId = chip?.getAttribute(MODEL_HINT_RUNTIME_ATTR) ?? undefined

  if (!model || !label) return undefined
  const required = chip?.hasAttribute(REQUIRED_REVIEWER_ATTR)

  if (!required && sentText !== undefined && !sentText.includes(`@${label}`)) return undefined

  return {
    model,
    label,
    ...(runtimeId ? { runtimeId } : {}),
    ...(required ? { required: true as const } : {}),
  }
}

/** Active models whose name or provider contains the query, in catalog order. */
export function matchModels(
  models: readonly MentionModel[],
  query: string,
  limit = 5,
): MentionModel[] {
  return models
    .filter((model) => mentionMatches(query, [model.label], [model.value, model.provider]))
    .slice(0, limit)
}
