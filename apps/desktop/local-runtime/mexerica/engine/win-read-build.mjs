import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [compiler, headers, library, output, ...extra] = process.argv.slice(2)
if (
  process.platform !== 'win32' ||
  extra.length ||
  ![compiler, headers, library, output].every((path) => path && isAbsolute(path))
) {
  throw new Error(
    'Usage (Windows): node win-read-build.mjs <cl.exe> <Node headers> <node.lib> <output dir>',
  )
}

mkdirSync(output, { recursive: true })
execFileSync(
  compiler,
  [
    '/nologo',
    '/std:c11',
    '/O2',
    '/W4',
    '/wd4996',
    '/MT',
    '/guard:cf',
    '/LD',
    `/I${headers}`,
    `/Fo${join(output, 'win-read.obj')}`,
    `/Fe${join(output, 'win-read.node')}`,
    fileURLToPath(new URL('./win-read.c', import.meta.url)),
    '/link',
    '/INCREMENTAL:NO',
    '/DELAYLOAD:node.exe',
    '/guard:cf',
    'delayimp.lib',
    'ntdll.lib',
    library,
  ],
  { cwd: output, shell: false, stdio: 'inherit' },
)
