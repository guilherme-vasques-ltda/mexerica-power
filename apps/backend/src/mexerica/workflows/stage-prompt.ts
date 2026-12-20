// Workflows (MEP-1389): the prompt an agent_step stage wakes its Bot with. Pure and bounded.
export const MAX_STAGE_PROMPT = 2000

export type StagePromptInput = {
  runId: string
  effectKey: string
  title: string
  instructions: string
  input?: string
  previousOutput?: string
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value

  return max <= 1 ? value.slice(0, Math.max(0, max)) : `${value.slice(0, max - 1)}…`
}

/** The prompt a Bot reads when an agent_step stage wakes its conversation. */
export function stagePrompt(stage: StagePromptInput): string {
  const head = `Workflow run ${stage.runId}, stage "${clip(stage.title.trim(), 80)}" (effect key ${stage.effectKey}).`
  const tail = `When this stage is done, call workflow_stage_report with runId "${stage.runId}", effectKey "${stage.effectKey}", outcome advance|retry|block|fail and a short summary.`
  const labels = ['Instructions', 'Input', 'Previous stage output']
  const values = [
    stage.instructions.trim(),
    (stage.input ?? '').trim() || '(none)',
    (stage.previousOutput ?? '').trim() || '(none)',
  ]
  const desired = [2000, 400, 400].map((max, index) => Math.min(max, (values[index] ?? '').length))
  const overhead = labels.reduce((sum, label) => sum + label.length + 4, 0) + 2
  const available = Math.max(0, MAX_STAGE_PROMPT - head.length - tail.length - overhead)
  const total = desired.reduce((sum, value) => sum + value, 0)
  const scaled =
    total <= available ? desired : desired.map((length) => Math.floor((length * available) / total))
  const contents = values.map((value, index) => clip(value, scaled[index] ?? 0))

  const body = labels.map((label, index) => `${label}:\n${contents[index] ?? ''}`).join('\n\n')

  return `${head}\n\n${body}\n\n${tail}`
}
