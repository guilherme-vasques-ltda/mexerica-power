import type { LineScan } from './blocks.ts'

const words = (list: string) => new Set(list.split(' '))

/** Commands that are only recognized with one of their own subcommands. */
const SUBCOMMANDS: Record<string, Set<string>> = {
  git: words(
    'add apply bisect blame branch checkout cherry-pick clean clone commit config diff fetch init log merge mv pull push rebase remote reset restore revert rm show stash status submodule switch tag worktree',
  ),
  npm: words(
    'audit ci exec i init install link login outdated publish run start test uninstall update view',
  ),
  pnpm: words('add build dev dlx exec i install remove run start store test up update'),
  yarn: words('add build dev dlx install remove run start test upgrade workspace'),
  bun: words('add build create install pm remove run test update x'),
  deno: words('cache compile fmt install lint run task test'),
  docker: words(
    'build buildx compose container cp exec image images inspect kill login logs network ps pull push restart rm rmi run start stop system tag volume',
  ),
  kubectl: words(
    'apply config create delete describe edit exec expose get label logs patch port-forward rollout scale top',
  ),
  helm: words('dependency install lint list repo rollback template uninstall upgrade'),
  gh: words('api auth gist issue pr release repo run secret workflow'),
  cargo: words('add bench build check clippy doc fmt install new publish run test update'),
  go: words('build env fmt generate get install mod run test tool vet'),
  pip: words('download freeze install list show uninstall wheel'),
  pip3: words('download freeze install list show uninstall wheel'),
  uv: words('add init lock pip python run sync tool venv'),
  poetry: words('add build init install lock publish remove run shell update'),
  brew: words('cask doctor info install link list search services tap uninstall update upgrade'),
  apt: words('install list purge remove search update upgrade'),
  'apt-get': words('install purge remove update upgrade'),
  terraform: words('apply destroy fmt import init output plan state validate workspace'),
  aws: words('configure ec2 ecr ecs iam lambda logs s3 s3api sts'),
  gcloud: words('app auth builds compute config container projects run storage'),
  systemctl: words('daemon-reload disable enable reload restart start status stop'),
}

/** Commands that are only recognized with an option, a path or an address. */
const TOOLS = words(
  'cat cd chmod chown cp curl dig du export find grep head jq kill ln ls make mkdir mv node npx nslookup openssl ping psql python python3 redis-cli rg rm rsync ruby scp sed ssh source tail tar touch unzip wget xargs yt-dlp zip',
)

// Words of a sentence about a command, never of the command.
const SENTENCE = words(
  'a an and are but can cannot com como da de deu do does doesnt e el en erro error está estoy falha falhou failed fails for funciona funcionou how if is isnt it la my na nao no not o on or os para pero por porque quando que se sem the then this to um uma when why with works y you your',
)

const MAX_LINE = 4000
const PROMPT = /^(?:\$|❯|➜)\s+/
const QUOTED = /"(?:[^"\\]|\\.)*"|'[^']*'/g
const EVIDENCE =
  /(?:^|\s)--?[A-Za-z]|&&|\s\||\s>{1,2}\s|:\/\/|(?:^|\s)[~.]?\.?\/|\w\/\w|\s\.{1,2}$|\s\S+\.\w{1,5}(?:\s|$)/

/** How sure a line is a terminal command: 2 on its own, 1 beside other commands, 0 not one. */
export function commandLine(line: string): 0 | 1 | 2 {
  if (line.length > MAX_LINE) return 0
  const prompt = PROMPT.test(line)
  const bare = line
    .replace(PROMPT, '')
    .replace(QUOTED, '""')
    .replace(/\\$/, '')
    .trim()
    .replace(/^(?:sudo\s+|[A-Z_][A-Z0-9_]*=\S*\s+)+/, '')

  if (/[^\x20-\x7e]/.test(bare) || /[?!:,;]$|\w\.$/.test(bare)) return 0
  const [command = '', ...rest] = bare.split(/\s+/)
  const known = Object.hasOwn(SUBCOMMANDS, command) ? SUBCOMMANDS[command] : undefined

  if (known ? !known.has(rest[0] ?? '') : !TOOLS.has(command)) return 0
  const args = known ? rest.slice(1) : rest

  if (args.some((word) => SENTENCE.has(word))) return 0
  // Plain words in a row read as a sentence, unless an option takes them.
  const plain = args.filter(
    (word, i) => /^[a-z]+$/i.test(word) && !(args[i - 1] ?? '').startsWith('-'),
  )

  if (plain.length > (known ? 3 : 1)) return 0
  if (EVIDENCE.test(' ' + args.join(' '))) return 2
  if (!known) return 0

  return prompt ? 2 : 1
}

/** How many lines from `from` are one group of commands, if any. */
export function commandLines(lines: string[], from: number): LineScan {
  let commands = 0
  let sure = false
  let end = from

  for (let i = from; i < lines.length;) {
    const line = lines[i] ?? ''
    const comment = i > from && /^#\s/.test(line)
    const level = comment ? 0 : commandLine(line)

    if (!comment && level === 0) break
    while (!comment && lines[i]?.endsWith('\\') && i + 1 < lines.length) i++
    i++
    if (comment) continue
    commands++
    sure ||= level === 2
    end = i
  }

  return { count: sure || commands >= 2 ? end - from : 0, next: Math.max(end, from + 1) }
}
