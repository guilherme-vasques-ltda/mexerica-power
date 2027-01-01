// What runs on a cloud computer to pack its work's files before it goes, and to put them back on the
// next one, at the same paths. Packed: the agent's whole workspace, hidden files and repositories
// included, and what it left in its home and the computer's. Not packed: sign-ins, which are hidden
// files of a home, the values the secure card saved, and the skills the server puts there itself.
import type { HostStart } from '../box-drivers/types'

/** More than this is not taken off the computer, which is then kept. */
export const MAX_PACKAGE_BYTES = 1024 ** 3

const PACKAGE = '"$HOME/.mexerica-work.tar.gz"'
const AGENT = '.local/share/mexerica/agent/users'

/** Ends the host first, so nothing changes what is packed. Answers its size and SHA-256. */
export const PACK_COMMAND = [
  'set -eu',
  'systemctl --user stop mexerica-agent 2>/dev/null || true',
  'systemctl --user stop nuphos-agent 2>/dev/null || true',
  'pkill -f "[h]ost.mjs" || true',
  'cd "$HOME"',
  'list="$(mktemp)"',
  '{',
  "  find . -mindepth 1 -maxdepth 1 ! -name '.*' ! -name nuphos-agent.log -print0",
  `  if [ -d ${AGENT} ]; then`,
  `    find ${AGENT} -mindepth 2 -maxdepth 2 -name workspace -print0`,
  `    find ${AGENT} -mindepth 6 -maxdepth 6 -path '*/pi-home/.mexerica/session-homes/*/*' ! -name '.*' ! -name personal-skills -print0`,
  '  fi',
  '} > "$list"',
  `tar --create --gzip --file ${PACKAGE} --exclude 'mexerica-secret-*' --exclude '*/workspace/.claude/skills.builtin*' --exclude '*/workspace/.claude/skills' --null --files-from "$list"`,
  'rm -f "$list"',
  `printf '%s %s\\n' "$(stat -c %s ${PACKAGE})" "$(sha256sum ${PACKAGE} | cut -d ' ' -f 1)"`,
].join('\n')

export function readPacked(answer: string): { size: number; sha256: string } {
  const [, size, sha256] = /^(\d{1,15}) ([0-9a-f]{64})\s*$/u.exec(answer) ?? []

  if (!size || !sha256) throw new Error('The computer did not say what it packed')
  if (Number(size) > MAX_PACKAGE_BYTES) throw new Error('The files are too large to keep')

  return { size: Number(size), sha256 }
}

/** The address goes in the environment, so no list of processes shows it. */
export const sendPackage = (url: string): HostStart => ({
  command: `set -eu\ncurl -fsS --retry 3 --upload-file ${PACKAGE} "$MEXERICA_WORK_URL"`,
  envs: { MEXERICA_WORK_URL: url },
})

/** `setup`, and then the files, before the host starts and any agent can look for them. */
export const withFiles = (setup: HostStart, url: string, sha256: string): HostStart => ({
  command: [
    setup.command,
    'set -eu',
    `curl -fsS --retry 3 --output ${PACKAGE} "$MEXERICA_WORK_URL"`,
    `printf '%s  %s\\n' "$MEXERICA_WORK_SHA256" ${PACKAGE} | sha256sum --check --quiet`,
    `tar --extract --gzip --file ${PACKAGE} --directory "$HOME"`,
    `rm -f ${PACKAGE}`,
  ].join('\n'),
  envs: { ...setup.envs, MEXERICA_WORK_URL: url, MEXERICA_WORK_SHA256: sha256 },
})
