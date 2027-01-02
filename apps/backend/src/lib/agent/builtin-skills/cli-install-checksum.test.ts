import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test } from 'bun:test'

const homes: string[] = []

afterEach(async () => {
  await Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true })))
})

// Stands for the publisher: every download is the same small archive, and its checksum is `sum`.
const curl = (sum: string) => `#!/bin/bash
out=""; url=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift ;; -*) ;; *) url="$1" ;; esac; shift; done
archive="$(dirname "$0")/../archive"
sum="${sum}"; [ "$sum" = right ] && sum="$(sha256sum <"$archive" | cut -d' ' -f1)"
case "$url" in
  */releases/latest) echo '"tag_name": "v1.0.0"' ;;
  */stable.txt) echo v1.0.0 ;;
  *.sha256sum) echo "$sum  helm" ;;
  *.sha256) printf '%s' "$sum" ;;
  *checksums.txt) for s in Linux Darwin; do for a in amd64 arm64; do echo "$sum  eksctl_\${s}_$a.tar.gz"; done; done ;;
  *) cp "$archive" "$out" ;;
esac
`

async function install(name: string, sum: string) {
  const home = await mkdtemp(join(tmpdir(), 'cli-install-'))

  homes.push(home)
  const bin = join(home, 'bin')
  const os = process.platform
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64'
  const folder = join(home, 'src', `${os}-${arch}`)
  const program = '#!/bin/bash\necho "gitVersion: v1.0.0"\n'

  await mkdir(bin)
  await mkdir(folder, { recursive: true })
  await writeFile(join(bin, 'curl'), curl(sum))
  await chmod(join(bin, 'curl'), 0o755)
  // Whatever folder the script picks, the program lands in the test's own.
  await mkdir(join(home, '.local/bin'), { recursive: true })
  await writeFile(join(bin, 'mv'), '#!/bin/bash\ncp "$1" "$HOME/.local/bin/$(basename "$2")"\n')
  await chmod(join(bin, 'mv'), 0o755)
  // One that is already on the machine does not run until the script installs its own.
  await writeFile(join(bin, name), `#!/bin/bash\nexec "$HOME/.local/bin/${name}" "$@"\n`)
  await chmod(join(bin, name), 0o755)
  for (const file of [join(folder, 'helm'), join(home, 'src', 'eksctl')]) {
    await writeFile(file, program)
    await chmod(file, 0o755)
  }
  if (name === 'kubectl') await writeFile(join(home, 'archive'), program)
  else Bun.spawnSync(['tar', '-czf', join(home, 'archive'), '-C', join(home, 'src'), '.'])
  const run = Bun.spawnSync(['bash', join(import.meta.dir, 'skills', name, 'scripts/install.sh')], {
    env: { HOME: home, PATH: `${bin}:${home}/.local/bin:/usr/bin:/bin` },
  })
  const installed = await readdir(join(home, '.local/bin'))

  return { code: run.exitCode, error: run.stderr.toString(), installed }
}

describe('a CLI is installed only as its publisher made it', () => {
  test.each(['helm', 'kubectl', 'eksctl'])('%s', async (name) => {
    expect(await install(name, 'right')).toMatchObject({ code: 0, installed: [name] })
    for (const sum of ['0'.repeat(64), '']) {
      const refused = await install(name, sum)

      expect(refused.code).not.toBe(0)
      expect(refused.error).toContain('checksum')
      expect(refused.installed).toEqual([])
    }
  })
})
