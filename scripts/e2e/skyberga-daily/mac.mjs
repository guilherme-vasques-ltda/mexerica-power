// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A disposable Mac reached by SSH: what is on it before and after, and the app opened on it.
// Never point it at a Mac a person uses: every attempt empties its Desktop and its Documents.
import { spawn, spawnSync } from 'node:child_process'

export const MARK = '.disposable-mac'
const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`

export function connect(alias) {
  const args = ['-o', 'BatchMode=yes', '-o', 'LogLevel=ERROR']
  const run = (script, { input = '', timeout = 30_000 } = {}) => {
    const ask = () =>
      spawnSync('ssh', [...args, alias, `/bin/bash -c ${quote(script)}`], {
        input,
        timeout,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      })
    const first = ask()
    // 255 is ssh itself: the way to the Mac dropped and is back a moment later.
    const { status, stdout, stderr } =
      first.status === 255 ? (spawnSync('sleep', ['8']), ask()) : first

    if (status !== 0) throw new Error(`The Mac answered ${String(status)}: ${stderr.slice(-400)}`)

    return stdout
  }

  run(`test -e ~/${MARK}`)

  return {
    run,
    /** The ports of this computer the Mac dials, and the Mac's port this computer dials. */
    tunnel: ({ out, back }) => {
      const child = spawn(
        'ssh',
        [
          ...args,
          ...['-N', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=5'],
          ...out.flatMap((port) => {
            const [there, here = there] = [port].flat()

            return ['-R', `127.0.0.1:${there}:127.0.0.1:${here}`]
          }),
          ...['-L', `127.0.0.1:${back}:127.0.0.1:${back}`, alias],
        ],
        { stdio: 'ignore' },
      )

      return () => child.kill()
    },
  }
}

/** An alert of macOS over the apps would spoil every request after it. */
const ALERTS = `osascript -e 'tell application "System Events" to count (windows of (processes whose name is "UserNotificationCenter" or name is "SecurityAgent"))'`

export function alerts(mac) {
  return mac
    .run(ALERTS)
    .split(/\D+/)
    .reduce((sum, count) => sum + Number(count), 0)
}

/** Every attempt starts the same: no document, no window, and only the files the request needs. */
export function reset(mac, { files = {}, folders = [], notes = [] } = {}) {
  mac.run(
    [
      `test -e ~/${MARK} || exit 9`,
      'for name in TextEdit Notes Preview; do pkill -9 -x "$name"; done',
      `osascript -e 'tell application "Safari" to close every window' -e 'tell application "Finder" to close every window' >/dev/null 2>&1`,
      'find ~/Desktop ~/Documents -mindepth 1 -maxdepth 1 ! -name ".*" -exec rm -rf {} +',
      ...folders.map((path) => `mkdir -p ~/${quote(path)}`),
      ...Object.entries(files).map(
        ([path, text]) =>
          `printf %s ${Buffer.from(text).toString('base64')} | base64 -D > ~/${quote(path)}`,
      ),
      ...notes.map(({ text }) => {
        const body = text
          .split('\n')
          .map((line) => `<div>${line}</div>`)
          .join('')

        const add = `const app = Application("Notes"); app.defaultAccount.defaultFolder.notes.push(app.Note({ body: ${JSON.stringify(body)} }))`

        return `osascript -l JavaScript -e ${quote(add)} >/dev/null`
      }),
      ...(notes.length ? ['pkill -9 -x Notes'] : []),
      'killall Finder 2>/dev/null; sleep 2; open -a Finder',
      'exit 0',
    ].join('\n'),
  )
}

const FILES = `cd ~ && find Desktop Documents -mindepth 1 -maxdepth 4 -not -path '*/.*' -print0 | while IFS= read -r -d '' path; do
name=$(printf %s "$path" | base64 | tr -d '\\n')
if [ -d "$path" ] && [ "\${path##*.}" != rtfd ]; then echo "D $name"
else echo "F $name $(textutil -convert txt -encoding UTF-8 -stdout "$path" 2>/dev/null | base64 | tr -d '\\n')"; fi; done`
const NOTES = `osascript -l JavaScript -e 'const app = Application("Notes"); JSON.stringify(app.notes().map((note) => ({ title: note.name(), text: note.plaintext() })))'`

const plain = (text) =>
  Buffer.from(text ?? '', 'base64')
    .toString('utf8')
    .normalize('NFC')

export function look(mac, { notes = false } = {}) {
  const world = { files: {}, folders: [], notes: [] }

  for (const line of mac.run(FILES).split('\n').filter(Boolean)) {
    const [kind, name, text] = line.split(' ')

    if (kind === 'D') world.folders.push(plain(name))
    else world.files[plain(name)] = plain(text)
  }
  if (notes)
    world.notes = JSON.parse(mac.run(NOTES)).map(({ title, text }) => ({
      title: title.normalize('NFC'),
      text: text.normalize('NFC'),
    }))

  return world
}
