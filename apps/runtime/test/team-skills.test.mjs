import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { nuphosRunSession, nuphosSyncRuntimeSkills } from '../image/runtime-defaults.mjs'
import * as teamSkills from '../image/team-skills.mjs'
import { teamSkillsCases } from './team-skills-cases.mjs'

// The image installs the script as an executable; in the repository it is not one.
const bin = mkdtempSync(join(tmpdir(), 'nuphos-sync-skills-'))
const script = join(bin, 'nuphos-sync-skills')

writeFileSync(
  script,
  `#!/bin/sh\nexec bash '${fileURLToPath(new URL('../image/sync-skills.sh', import.meta.url))}'\n`,
  { mode: 0o755 },
)
after(() => rmSync(bin, { recursive: true, force: true }))

teamSkillsCases(
  (params, { workspace }) =>
    nuphosSyncRuntimeSkills(params, { script, workspace, env: { PATH: process.env.PATH } }),
  teamSkills.nuphosShowTeamSkills,
  // As a pod's init container and the provisioner run it.
  ({ workspace, url }) =>
    promisify(execFile)(script, {
      env: {
        PATH: process.env.PATH,
        NUPHOS_RUNTIME_WORKSPACE: workspace,
        NUPHOS_RUNTIME_SKILLS_URL: url,
        NUPHOS_RUNTIME_SKILLS_TOKEN: 'token',
      },
    }),
)

test("Codex is given the team's skills before its session opens, and one that refuses still opens", async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'nuphos-codex-skills-'))
  const calls = []
  const agent = {
    codexAcpClient: {
      codexClient: {
        sendRequest: ({ method, params }) => {
          calls.push([method, params.extraRoots])

          return Promise.reject(new Error('unknown method'))
        },
      },
    },
    nuphos_newSession: async () => {
      calls.push('session')

      return { sessionId: 's' }
    },
  }

  t.after(() => rmSync(home, { recursive: true, force: true }))
  await nuphosRunSession(agent, {}, 'newSession', () =>
    teamSkills.nuphosOpenTeamSkills({
      workspace: join(home, 'workspace'),
      home,
      download: async () => undefined,
    }),
  )
  assert.deepEqual(calls, [['skills/extraRoots/set', [join(home, '.agents/skills')]], 'session'])
})

test('the built-in skills a runtime knows are the ones the backend ships with scripts', () => {
  const skills = new URL('../../backend/src/lib/agent/builtin-skills/skills/', import.meta.url)
  const shipped = readdirSync(skills).filter((name) =>
    readdirSync(new URL(`${name}/`, skills), { recursive: true, withFileTypes: true }).some(
      (entry) => entry.isFile() && !entry.name.endsWith('.md'),
    ),
  )

  assert.deepEqual([...teamSkills.BUILTIN_SKILLS].sort(), shipped.sort())
})
