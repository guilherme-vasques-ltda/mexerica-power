import { createHash } from 'node:crypto'

import {
  COMPACTION_CONTEXT_TOKENS,
  CONTEXT_BYTES_PER_TOKEN,
  IMAGE_CONTEXT_TOKENS,
} from '../../../../../packages/context-budget/src/weights.ts'

import {
  canRetryWithoutImages,
  countResponsesImages,
  projectResponsesImages,
} from './responses-images.mjs'

const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const instructions = (item) => item.role === 'developer' || item.role === 'system'
const compactionModels = /^gpt-6\.[123]-(?:astra|sol|terra)(?:-|$)/u

function estimate(body) {
  let fixed = 0
  let file = false
  let video = false
  const text = JSON.stringify(body, (_name, value) => {
    if (value?.type === 'input_video') video = true
    if (value?.type === 'input_image') {
      fixed += IMAGE_CONTEXT_TOKENS
      return null
    }
    if (value?.type === 'input_file') {
      file = true
      return { type: value.type }
    }
    if (value?.type === 'compaction') {
      fixed += COMPACTION_CONTEXT_TOKENS
      return null
    }
    if (value?.type === 'reasoning') {
      const { encrypted_content: _, ...item } = value

      return item
    }

    return value
  })

  return {
    tokens: Math.ceil(Buffer.byteLength(text) / CONTEXT_BYTES_PER_TOKEN) + fixed,
    fixed,
    file,
    video,
  }
}

function countPayload({
  input,
  instructions,
  model,
  tools,
  tool_choice,
  text,
  reasoning,
  parallel_tool_calls,
}) {
  return Object.fromEntries(
    Object.entries({
      input,
      instructions,
      model,
      tools,
      tool_choice,
      text,
      reasoning,
      parallel_tool_calls,
      truncation: 'disabled',
    }).filter(([, value]) => value !== undefined),
  )
}

function completeTools(input) {
  const pending = new Set()
  for (const { type, call_id } of input) {
    if (type === 'function_call' || type === 'custom_tool_call') pending.add(call_id)
    if (
      (type === 'function_call_output' || type === 'custom_tool_call_output') &&
      !pending.delete(call_id)
    )
      return false
  }

  return pending.size === 0
}

function compactItem(item) {
  if (
    item?.type !== 'compaction' ||
    typeof item.id !== 'string' ||
    !item.id.startsWith('cmp_') ||
    typeof item.encrypted_content !== 'string' ||
    !item.encrypted_content.length
  )
    return undefined

  return { type: 'compaction', id: item.id, encrypted_content: item.encrypted_content }
}

function matchesCheckpoint(saved, authority, raw) {
  return (
    saved?.authority === authority &&
    saved.length <= raw.length &&
    saved.digest === digest(raw.slice(0, saved.length))
  )
}

export function responsesContext({
  window,
  output,
  key,
  checkpoint,
  prepared,
  prepareSummary,
  count,
  supportsImages,
}) {
  const inputBudget = window > output ? window - output : 0
  const threshold = Math.floor(inputBudget * 0.8)
  let current
  let saved = checkpoint
  let lastPayload
  let lastInput
  let preparation
  let omitImages = supportsImages === false

  async function prepare(payload, signal) {
    signal?.throwIfAborted()
    preparation = undefined
    const raw = payload.input
    let countInstructions = 0

    while (countInstructions < raw.length && instructions(raw[countInstructions]))
      countInstructions++
    const prefix = raw.slice(0, countInstructions)
    const authority = digest([key, countPayload({ ...payload, input: prefix })])
    if (!(inputBudget > 0 && matchesCheckpoint(saved, authority, raw))) saved = undefined
    const early =
      !omitImages &&
      threshold > 0 &&
      matchesCheckpoint(prepared, authority, raw) &&
      prepared.length > (saved?.length ?? 0)
        ? prepared
        : undefined
    const replay = early ?? (saved && { ...saved, items: [saved.item] })
    const candidate =
      replay && !omitImages ? [...prefix, ...replay.items, ...raw.slice(replay.length)] : raw
    const earlier =
      replay && !omitImages ? countResponsesImages(raw.slice(countInstructions, replay.length)) : 0
    const { input, omitted } = projectResponsesImages(candidate, omitImages, earlier)
    const compact =
      threshold >= 1000 &&
      compactionModels.test(payload.model) &&
      (replay || raw.some((item) => item.role === 'assistant')) &&
      completeTools(input)
    if (inputBudget > 0) {
      const measure = countPayload({ ...payload, input })
      const local = estimate(measure)
      let tokens = local.tokens

      if (count && !local.video && !local.fixed && (local.file || tokens >= threshold * 0.75)) {
        const value = await count(measure, signal)

        signal?.throwIfAborted()
        if (
          value?.object !== 'response.input_tokens' ||
          !Number.isSafeInteger(value.input_tokens) ||
          value.input_tokens < 0
        )
          throw new Error('Invalid context count')
        tokens = value.input_tokens
      }
      if (tokens > inputBudget && !compact) throw new Error('Responses context budget exceeded')
    }
    current =
      threshold >= 1000 && compactionModels.test(payload.model) && !omitImages && !omitted
        ? { authority, raw, input, prefixLength: prefix.length, early, compact }
        : undefined
    lastPayload = payload
    lastInput = input

    return {
      ...payload,
      input,
      max_output_tokens: output,
      store: false,
      truncation: 'disabled',
      prompt_cache_key: key,
      context_management: compact
        ? [{ type: 'compaction', compact_threshold: threshold }]
        : undefined,
    }
  }

  return {
    prepare,
    async retryWithoutImages(signal) {
      if (omitImages || !lastInput || !canRetryWithoutImages(lastInput)) return
      if (!canRetryWithoutImages(lastPayload.input)) return
      omitImages = true

      return prepare(lastPayload, signal)
    },
    observe(event) {
      if (!current || event.type !== 'response.completed' || event.response?.status !== 'completed')
        return
      const { authority, raw, input, prefixLength, early, compact } = current
      const item = compact && compactItem(event.response.output?.[0])
      const used = event.response.usage?.input_tokens

      if (item) {
        saved = { authority, item, length: raw.length, digest: digest(raw) }
      }
      if (Number.isSafeInteger(used) && used >= 0)
        preparation = {
          used,
          nativeAt: threshold,
          nativeCompacted: Boolean(item),
          usedPrepared: Boolean(early),
          ...(compact &&
            !item &&
            prepareSummary > 0 &&
            used >= prepareSummary && {
              source: {
                authority,
                length: raw.length,
                digest: digest(raw),
                input: input.slice(prefixLength),
                key,
              },
            }),
        }
      current = undefined
    },
    checkpoint: () => saved,
    preparation: () => preparation,
  }
}
