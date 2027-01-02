// What runs on a cloud computer to pack its work's files before it goes, and to put them back on the
// next one, at the same paths. Packed: the agent's whole workspace, its home and the computer's, with
// hidden files and repositories. Not packed: what the computer had before any work began, programs
// installed on it, the sign-ins and caches named here, the values the secure card saved, and the
// skills the server puts there itself.
import type { HostStart } from '../box-drivers/types'

/** One that stalls is given up and tried again, or it would hold the computer until its time is over. */
const CURL = 'curl -fsS --retry 3 --speed-limit 1024 --speed-time 20'

/** More than this is not taken off the computer, which is then kept. */
export const MAX_PACKAGE_BYTES = 1024 ** 3

const PACKAGE = '"$HOME/.mexerica-work.tar.gz"'
/** The hidden names the computer had before its agent first started. */
const BEFORE = '"$HOME/.mexerica-before"'
const AGENT = '.local/share/mexerica/agent/users'
const SHELVES = ['.config', '.local/share']

/** In a home and never packed: sign-ins, what belongs to an agent's CLI or to us, and caches. */
const LEFT = `
  .ssh .gnupg .password-store .netrc .git-credentials .pgpass .my.cnf .Xauthority .pki
  .aws .azure .kube .docker .boto .oci .fly .supabase .terraform.d .vercel .npmrc .pypirc
  .claude .claude.json .codex .cursor .gemini .grok .hermes .kimi-code .opencode .pi .prime .vibe
  .mozilla .thunderbird .cache .npm .nvm .bun .cargo .rustup .config .local
  .mexerica .mexerica-before .mexerica-work.tar.gz .mexerica-work.since .nuphos-install.lock
  .ascii .ascii-agent .cua-driver .system-config .xsession-errors .xsession-errors.old
  personal-skills nuphos-agent.log
  .config/mexerica .config/nuphos .config/systemd .config/boat .config/gh .config/glab-cli
  .config/hub .config/gcloud .config/doctl .config/op .config/rclone .config/containers
  .config/stripe .config/netlify .config/configstore .config/opencode .config/chromium
  .config/google-chrome .config/BraveSoftware .config/microsoft-edge .config/mozilla
  .config/pulse .config/dconf .config/sunshine
  .local/share/mexerica .local/share/nuphos .local/share/keyrings .local/share/opencode
  .local/share/com.vercel.cli .local/share/pnpm .local/share/Trash`
  .trim()
  .split(/\s+/u)

const words = (names: string[]) => names.map((name) => `'${name}'`).join(' ')

/** What is in a home and, for the two folders every program shares, in those; but not in a list. */
const TAKE = `take() {
  (
    cd "$1"
    find . -mindepth 1 -maxdepth 1 -printf '%P\\0'
    for shelf in ${SHELVES.join(' ')}; do
      if [ -d "$shelf" ] && [ ! -L "$shelf" ]; then find "$shelf" -mindepth 1 -maxdepth 1 -print0; fi
    done
  ) | { grep -zvxF -f "$2" || true; } | sed -z "s|^|$3|"
}`

const STOP_HOST = [
  'systemctl --user stop mexerica-agent 2>/dev/null || true',
  'systemctl --user stop nuphos-agent 2>/dev/null || true',
  'pkill -f "[h]ost.mjs" || true',
]

/** Everything to pack, by name, in "$work/list". A list cut short would leave files behind, so any
 * step that fails ends it. */
const LIST = [
  'cd "$HOME"',
  `test -f ${BEFORE}`,
  'work="$(mktemp -d)"',
  'trap \'rm -rf "$work"\' EXIT',
  `printf '%s\\n' ${words(LEFT)} > "$work/left"`,
  `cat ${BEFORE} "$work/left" > "$work/home"`,
  '{',
  '  take . "$work/home" ""',
  `  if [ -d ${AGENT} ]; then`,
  `    find ${AGENT} -mindepth 2 -maxdepth 2 -name workspace -print0`,
  `    find ${AGENT} -mindepth 5 -maxdepth 5 -type d -path '*/pi-home/.mexerica/session-homes/*' -print0 |`,
  '      while IFS= read -r -d \'\' home; do take "$home" "$work/left" "$home/"; done',
  '  fi',
  '} > "$work/list"',
]

/** Nothing packed may have changed after this was touched. */
const SINCE = '"$HOME/.mexerica-work.since"'

const pack = (live: boolean) =>
  [
    'set -euo pipefail',
    TAKE,
    ...(live ? [] : [...STOP_HOST, `touch ${SINCE}`]),
    ...LIST,
    // Beside the built-in skills, in a folder shared with them, may be one the agent made.
    ': > "$work/skills"',
    `for claude in ${AGENT}/*/workspace/.claude; do`,
    '  if [ -L "$claude/skills" ]; then printf \'%s\\n\' "$claude/skills" >> "$work/skills"; fi',
    '  for tree in "$claude"/skills.*; do',
    '    if [ ! -f "$tree/.installed.json" ]; then continue; fi',
    '    printf \'%s\\n\' "$tree/.installed.json" >> "$work/skills"',
    '    for skill in "$tree"/*; do',
    '      if grep -qF "\\"$(basename "$skill")\\"" "$tree/.installed.json"; then printf \'%s\\n\' "$skill" >> "$work/skills"; fi',
    '    done',
    '  done',
    'done',
    `tar --create --gzip --file ${PACKAGE} --anchored --no-wildcards --exclude-from "$work/skills" --wildcards --exclude '*/.mexerica-attachments/mexerica-secret-*' --null --files-from "$work/list"${live ? ' || [ $? -eq 1 ]' : ''}`,
    `printf '%s %s\\n' "$(stat -c %s ${PACKAGE})" "$(sha256sum ${PACKAGE} | cut -d ' ' -f 1)"`,
  ].join('\n')

/** Ends the host first, so nothing changes what is packed. Answers its size and SHA-256. */
export const PACK_COMMAND = pack(false)

/** With the work going on, where a file may change as it is read: for when nothing better is left. */
export const COPY_COMMAND = pack(true)

/** Names one thing that changed since it was packed, as a program left running may do. */
export const CHANGED_COMMAND = [
  'set -euo pipefail',
  TAKE,
  ...LIST,
  `test -f ${SINCE}`,
  // All of it is read: one that stops halfway would end what writes to it with an error.
  `xargs -0 -r -a "$work/list" sh -c 'for one; do find "./$one" -cnewer "$HOME/.mexerica-work.since" -print; done' sh > "$work/changed"`,
  'head -n 1 "$work/changed"',
].join('\n')

export function readPacked(answer: string): { size: number; sha256: string } {
  const [, size, sha256] = /^(\d{1,15}) ([0-9a-f]{64})\s*$/u.exec(answer) ?? []

  if (!size || !sha256) throw new Error('The computer did not say what it packed')
  if (Number(size) > MAX_PACKAGE_BYTES) throw new Error('The files are too large to keep')

  return { size: Number(size), sha256 }
}

/** The address goes in the environment, so no list of processes shows it. */
export const sendPackage = (url: string): HostStart => ({
  command: `set -eu\n${CURL} --upload-file ${PACKAGE} "$MEXERICA_WORK_URL"`,
  envs: { MEXERICA_WORK_URL: url },
})

/** `setup`, a note of what is there by then, and the files, before the host and any agent start. */
export const prepared = (setup: HostStart, files?: { url: string; sha256: string }): HostStart => ({
  command: [
    setup.command,
    'set -eu',
    TAKE,
    'cd "$HOME"',
    `if [ ! -f ${BEFORE} ]; then take . /dev/null "" | tr '\\0' '\\n' | grep '^\\.' > ${BEFORE} || true; fi`,
    ...(files
      ? [
          `${CURL} --output ${PACKAGE} "$MEXERICA_WORK_URL"`,
          `printf '%s  %s\\n' "$MEXERICA_WORK_SHA256" ${PACKAGE} | sha256sum --check --quiet`,
          `tar --extract --gzip --file ${PACKAGE} --directory "$HOME"`,
          `rm -f ${PACKAGE}`,
        ]
      : []),
  ].join('\n'),
  envs: {
    ...setup.envs,
    ...(files ? { MEXERICA_WORK_URL: files.url, MEXERICA_WORK_SHA256: files.sha256 } : {}),
  },
})
