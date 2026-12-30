// A small, validated preference carried by a message: the model the person asked for
// the subtasks of that request. It never changes the conversation's own model.
import { fenceUntrusted } from '@/lib/agent/untrusted-content'

import { inertGuide } from './delegation-guide/guide'
import { stripInvisibleChars } from './invisible-chars'

export const MODEL_HINT_MODEL_MAX = 500
export const MODEL_HINT_RUNTIME_MAX = 256
export const MODEL_HINT_LABEL_MAX = 200

export type ModelHint = { model: string; runtimeId?: string; label?: string; required?: true }

export type MessageHintMetadata = { modelHint?: ModelHint }

const nonEmpty = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max

export function parseModelHint(value: unknown): ModelHint | undefined {
  if (!value || typeof value !== 'object') return undefined
  const hint = value as Partial<ModelHint>

  if (!nonEmpty(hint.model, MODEL_HINT_MODEL_MAX)) return undefined
  if (hint.runtimeId !== undefined && !nonEmpty(hint.runtimeId, MODEL_HINT_RUNTIME_MAX))
    return undefined
  if (hint.label !== undefined && !nonEmpty(hint.label, MODEL_HINT_LABEL_MAX)) return undefined

  return {
    model: hint.model.trim(),
    ...(hint.required === true ? { required: true as const } : {}),
    ...(hint.runtimeId ? { runtimeId: hint.runtimeId.trim() } : {}),
    ...(hint.label ? { label: hint.label.trim() } : {}),
  }
}

/** The inert block a turn reads: above the delegation guide, still under team permissions. */
export function modelHintMetadata<T extends object>(
  source: unknown,
  value: unknown,
  fields: T,
): T & MessageHintMetadata {
  const modelHint = source === 'nuphos' ? parseModelHint(value) : undefined

  return modelHint ? { ...fields, modelHint } : fields
}

/** Builds the attribution header: metadata envelope, inert model hint, then the quoted reply. */
export function attributionWithHint(
  metadata: MessageHintMetadata,
  envelope: string,
  quoted: string | undefined,
  note: string,
): string {
  const hint = metadata.modelHint ? modelHintBlock(metadata.modelHint) : undefined
  const reply = quoted && fenceUntrusted('replied-message', quoted, note)

  return [envelope, hint, reply].filter(Boolean).join('\n\n')
}

export function modelHintBlock(hint: ModelHint): string {
  const clean = (text: string) => inertGuide(stripInvisibleChars(text))
  const name = clean(hint.label ?? hint.model)
  const choice = {
    model: clean(hint.model),
    ...(hint.runtimeId ? { runtimeId: clean(hint.runtimeId) } : {}),
  }

  const ask = hint.required
    ? `For this request the person requires ${JSON.stringify(name)} (${JSON.stringify(choice)}) for exactly one delegated review step. Pass both model and runtimeId to berga_delegate. If it cannot start, explain why and ask the person what to do. A report or route alone does not confirm a model.`
    : `The person asked for the model ${JSON.stringify(name)} (${JSON.stringify(choice)}) for the subtasks of this request: pass it as the step's model when you delegate. This applies above the delegation guide and remains subject to the team's permissions. If it is refused or unavailable, say so in plain words and follow the delegation guide. It never changes this conversation's own model.`

  return ['<nuphos_model_hint>', ask, '</nuphos_model_hint>'].join('\n')
}
