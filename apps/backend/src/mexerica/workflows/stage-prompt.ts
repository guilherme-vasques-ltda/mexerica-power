// Workflows (MEP-1389): the prompt an agent_step stage wakes its Bot with. Pure and bounded.
import { fenceUntrusted, UNTRUSTED_NOTE } from '@/lib/agent/untrusted-content'

/**
 * Holds the longest instructions a step takes, the guidance and the notes, all whole: only the run's
 * input and the previous output shrink to fit.
 */
export const MAX_STAGE_PROMPT = 5000
/** What a definition accepts: longer instructions are refused when saved, never cut here. */
export const MAX_INSTRUCTIONS = 2000

export type StagePromptInput = {
  runId: string
  effectKey: string
  title: string
  instructions: string
  input?: string
  previousOutput?: string
  /** What a person asked for when they sent the Bot over a failed step again. */
  guidance?: string
  /** The steps before this one that no Bot finished. */
  notes?: string
}

const GUIDANCE_NOTE = 'A person asks to redo only this stage, as above.'

function clip(value: string, max: number): string {
  if (value.length <= max) return value

  return max <= 1 ? value.slice(0, Math.max(0, max)) : `${value.slice(0, max - 1)}…`
}

type PromptExcerpt =
  { state: 'complete' | 'partial'; text: string } | { state: 'absent' | 'omitted' }

function excerpt(value: string, limit: number): PromptExcerpt {
  if (!value) return { state: 'absent' }
  if (!limit) return { state: 'omitted' }

  return { state: value.length <= limit ? 'complete' : 'partial', text: clip(value, limit) }
}

/** The prompt and its readable excerpts share the same budget, including the untrusted fences. */
export function renderStagePrompt(stage: StagePromptInput) {
  const head = `Workflow run ${stage.runId}, stage "${clip(stage.title.trim(), 80)}" (effect key ${stage.effectKey}).`
  const tail = `When this stage is done, call workflow_stage_report with runId "${stage.runId}", effectKey "${stage.effectKey}", outcome advance|retry|block|fail and a short summary.`
  const instructions = clip(stage.instructions.trim(), MAX_INSTRUCTIONS)
  const input = (stage.input ?? '').trim()
  const previous = (stage.previousOutput ?? '').trim()
  // `<` would grow when fenced, and the guidance is never cut.
  const guidance = stage.guidance?.replaceAll('<', '‹')
  const said = [
    ...(guidance ? [fenceUntrusted('guidance', guidance, GUIDANCE_NOTE)] : []),
    ...(stage.notes ? [stage.notes] : []),
  ]
  const render = ([inputLimit, previousLimit]: readonly [number, number]) => {
    const body = [
      `Instructions:\n${instructions}`,
      ...said,
      `Input:\n${fenceUntrusted('workflow-input', clip(input || '(none)', inputLimit), UNTRUSTED_NOTE)}`,
      `Previous stage output:\n${fenceUntrusted('workflow-previous-output', clip(previous || '(none)', previousLimit), UNTRUSTED_NOTE)}`,
    ].join('\n\n')

    return `${head}\n\n${body}\n\n${tail}`
  }
  let limits: [number, number] = [
    Math.min(400, (input || '(none)').length),
    Math.min(400, (previous || '(none)').length),
  ]
  let text = render(limits)

  for (let step = 0; step < 20 && text.length > MAX_STAGE_PROMPT; step += 1) {
    const empty = render([0, 0])
    const span = text.length - empty.length

    if (span <= 0) break
    const scale = Math.max(0, (MAX_STAGE_PROMPT - empty.length) / span)

    limits = [Math.floor(limits[0] * scale), Math.floor(limits[1] * scale)]
    text = render(limits)
  }

  if (text.length > MAX_STAGE_PROMPT) {
    limits = [0, 0]
    text = clip(render(limits), MAX_STAGE_PROMPT)
  }

  return {
    text,
    input: excerpt(input, limits[0]),
    previousOutput: excerpt(previous, limits[1]),
    guidance: guidance ?? null,
  }
}

/** The prompt a Bot reads when an agent_step stage wakes its conversation. */
export const stagePrompt = (stage: StagePromptInput): string => renderStagePrompt(stage).text
