import { existsSync } from 'node:fs'
import path from 'node:path'

import { mexericaPath } from '../../../../brand/protected-paths.ts'

export function runtimeOverridePath(root: string, file = ''): string {
  const at = file ? path.join(root, file) : root

  return process.env.NUPHOS_LOCAL_RUNTIME_DIR ? mexericaPath(at, 'NUPHOS_LOCAL_RUNTIME_DIR') : at
}

export function availableRuntimeProgram(root: string, file = ''): string | undefined {
  try {
    const program = runtimeOverridePath(root, file)

    return existsSync(program) ? program : undefined
  } catch {
    return undefined
  }
}

export function cliHostPaths(entry: string | undefined) {
  const bundle = process.env.NUPHOS_LOCAL_RUNTIME_DIR || path.dirname(entry ?? '.')
  const home = process.env.NUPHOS_AGENT_HOME

  if (!home) throw new Error('NUPHOS_AGENT_HOME is not set; run this through `nuphos agent`.')
  const dataDir = mexericaPath(home, 'NUPHOS_AGENT_HOME')

  for (const name of ['device-identity.json', 'device-credential.json'])
    mexericaPath(path.join(dataDir, name), 'NUPHOS_AGENT_HOME')

  return { bundleRoot: mexericaPath(bundle, 'NUPHOS_LOCAL_RUNTIME_DIR'), dataDir }
}
