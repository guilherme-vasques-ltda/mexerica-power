// Mexerica (MEP-2716): the project's files for a toolless Pi turn of a shared conversation. Loaded
// into Pi as an extension: the same reads as Claude Code's server, over this computer's own copy.
// mexerica/pi-turn-profile.mjs lets no other tool run, and mexerica/pi-approvals.mjs asks before each
// call, which the server answers one at a time.
import { mexericaProjectFiles, PROJECT_TOOLS, WRITE_TOOLS } from './server.mjs'
import { mexericaProjectCopy } from './turn.mjs'

export default async function projectFiles(pi) {
  const { env } = process

  if (env.MEXERICA_TOOLLESS_TURN !== '1' || !env.MEXERICA_PROJECT_FILES) return
  const copy = await mexericaProjectCopy(
    env.MEXERICA_PROJECT_FILES,
    env,
    env.MEXERICA_PROJECT_STAGE,
  )

  if (!copy) return
  // Written beside this file when the app is built; without it nothing is offered.
  const { redact } = await import('./secret-rule.mjs')
  const { saved, staging } = copy
  const run = mexericaProjectFiles(copy.folder, redact, { saved, staging })
  const repos = `The repositories of the project, by name: ${copy.repos.join(', ')}.`

  for (const tool of staging ? [...PROJECT_TOOLS, ...WRITE_TOOLS] : PROJECT_TOOLS)
    pi.registerTool({
      name: `mcp__mexerica_files__${tool.name}`,
      label: tool.name,
      description: `${tool.description} ${repos}`,
      parameters: tool.inputSchema,
      execute: async (_id, input) => {
        try {
          return { content: [{ type: 'text', text: run[tool.name](input) }], details: {} }
        } catch (error) {
          // A system error names a path of this computer.
          throw new Error(
            error.code ? 'Only the files of this project can be used.' : error.message,
          )
        }
      },
    })
}
