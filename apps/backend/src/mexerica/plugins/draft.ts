// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { permit, equalProject, invalid, missing } from './contract'

import type { Connection, StepInput, Step } from './contract'

export function draftSteps(
  connections: Connection[],
  bot: string,
  project: string,
  input: StepInput[],
) {
  const versions: string[] = []
  const steps: Step[] = input.map((step, index) => {
    if (step.after !== undefined && step.after >= index) throw invalid()
    const c = connections.find((d) => d.id === step.destination)

    if (
      step.destination !== 'local' &&
      (!c || !equalProject(c.name, project) || c.grants[bot] !== 'approve')
    )
      throw missing()
    versions.push(c ? permit(c, bot) : 'local')
    const label = c
      ? [
          c.target.provider,
          c.target.organization,
          c.target.host,
          c.target.endpoint,
          c.target.project,
          c.target.branch,
          c.target.captain,
          c.target.agent,
        ]
          .filter(Boolean)
          .join(' · ')
      : 'Mexerica'

    return { ...step, label, status: 'draft' as const }
  })

  return { steps, versions }
}
