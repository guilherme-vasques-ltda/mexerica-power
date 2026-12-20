// The model chips the composer offers when typing @, and the structured preference
// they send with the turn. Never the conversation's own model.
import type { AgentMessageModelHint } from '../../api/mention-types'

export type MentionModel = {
  value: string
  label: string
  provider: string
  runtimeId?: string
}

export const MODEL_HINT_ATTR = 'data-model-hint'
export const MODEL_HINT_LABEL_ATTR = 'data-model-label'
export const MODEL_HINT_RUNTIME_ATTR = 'data-model-runtime'

/** The clean `@Name` chip; its model travels in data attributes, not in the text. */
export function modelChip(model: MentionModel): HTMLElement {
  const chip = document.createElement('span')

  chip.contentEditable = 'false'
  chip.setAttribute(MODEL_HINT_ATTR, model.value)
  chip.setAttribute(MODEL_HINT_LABEL_ATTR, model.label)
  if (model.runtimeId) chip.setAttribute(MODEL_HINT_RUNTIME_ATTR, model.runtimeId)
  chip.className = 'rounded px-0.5 font-medium text-primary bg-state-selected'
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
  if (sentText !== undefined && !sentText.includes(`@${label}`)) return undefined

  return { model, label, ...(runtimeId ? { runtimeId } : {}) }
}

/** Active models whose name or provider contains the query, in catalog order. */
export function matchModels(
  models: readonly MentionModel[],
  query: string,
  limit = 5,
): MentionModel[] {
  const needle = query.toLowerCase()

  return models
    .filter((model) =>
      [model.label, model.value, model.provider].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    )
    .slice(0, limit)
}
