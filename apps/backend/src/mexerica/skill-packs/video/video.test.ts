import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeEach, describe, expect, test } from 'bun:test'

import { discoverSkills } from '@/lib/agent/skill-store/github/discover'
import { scanSkill } from '@/mexerica/skill-validation/scan'

import { packArchive } from '../archive'
import { latestCommit } from '../github'
import { packDownload } from '../packs'
import { skillPackSource } from '../sources'

import type { SkillPackDeps } from '../packs'

const pack = skillPackSource('video-editing')
const text = (value: string) => new TextEncoder().encode(value)
const section = (title: string, body = 'text') => `${title}\n\n${body}\n\n`
const page = [
  '---\nname: ffmpeg-skill\ndescription: x\n---\n\nRun `npx -y ffmpeg-skill`\n\n',
  section(
    '## Change a video or a sound',
    '`--no-ums` (every um and uh out; needs `ffmpeg-skill setup speech`)',
  ),
  section(
    '## Somebody talks: a finished clip',
    '`--who left`, `--page` (one HTML file in which a\nperson can change the clip and gets a line to paste back to you).',
  ),
  section('## Choose between takes by conversation', 'video-editing/takes'),
  section('## What needs a tool of its own'),
  section('## Subtitles with approved timing'),
  section('## Look', 'all. `ffmpeg-skill review IN` lets the person edit by hand in the browser.'),
  section('## The answer', '`--overwrite`'),
].join('')
const files = (body = page) =>
  new Map([
    ['ffmpeg-skill/LICENSE', text('MIT License\n\nPermission is hereby granted, free of charge')],
    ['ffmpeg-skill/README.md', text('readme')],
    ['ffmpeg-skill/skills/ffmpeg-skill/SKILL.md', text(body)],
  ])
const asked: (string | null)[] = []
const download = async (_source: unknown, ref: string | null) => {
  asked.push(ref)

  return { commitSha: ref ?? 'head', files: files(), skipped: [] }
}

describe('the video editing pack', () => {
  test('always reads the commit we chose and never asks the source for a newer one', async () => {
    const archive = await packArchive(pack, null, download)

    expect(asked).toEqual([pack.commit!])
    expect(archive?.commitSha).toBe(pack.commit)
    expect(await latestCommit(pack, null)).toEqual({ status: 'new', sha: pack.commit!, etag: null })
  })

  test('refuses any other commit', async () => {
    const deps = { download, offered: { has: async () => true } } as unknown as SkillPackDeps
    const source = { owner: pack.owner, repo: pack.repo, ref: null, subpath: null }

    await expect(packDownload(pack, deps)(source, 'b'.repeat(40))).rejects.toMatchObject({
      code: 'skill_pack_unknown_commit',
    })
  })

  test('installs our rules, our runner and the license, without what the runner refuses', async () => {
    const [skill] = discoverSkills((await packArchive(pack, null, download))!.files, null)
    const read = (name: string) => new TextDecoder().decode(skill!.files.get(name))

    expect(new Set(skill!.files.keys())).toEqual(new Set(['LICENSE', 'SKILL.md', 'run.mjs']))
    expect(read('LICENSE')).toContain(pack.license.marker)
    expect(read('SKILL.md')).toContain("Only edit the person's own videos")
    for (const refused of ['setup speech', 'video-editing/takes', '--overwrite', ' review IN'])
      expect(read('SKILL.md')).not.toContain(refused)
    const scan = await scanSkill(
      new Map([...skill!.files].map(([path, data]) => [path, Buffer.from(data)])),
      { sourcePath: skill!.path, readinessName: skill!.name },
    )

    expect(scan).toMatchObject({ outcome: 'pass', warnings: [] })
  })

  test('says so when the author rewrites a part we use', () => {
    expect(() => pack.adapt!(files(page.replace('## Look', '## See')))).toThrow('## Look')
  })
})

describe('run.mjs', () => {
  const node = Bun.which('node')!
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'video-pack-')))
  const videos = join(home, 'videos')

  mkdirSync(videos)
  writeFileSync(join(videos, 'talk.mp4'), 'x')
  afterAll(() => rmSync(home, { recursive: true, force: true }))
  const script = join(import.meta.dir, 'run.mjs')
  const programs = join(home, 'programs')
  const turn = join(home, 'session', '.mexerica-turn.json')
  /** What the agent's adapter writes while an answer runs (apps/runtime/image/mexerica/turn-running.mjs). */
  const answer = (pid = process.pid) => {
    const ffmpeg = join(import.meta.dir, '../../../../../runtime/image/mexerica/ffmpeg.mjs')

    mkdirSync(join(home, 'session'), { recursive: true })
    writeFileSync(turn, JSON.stringify({ pid, programs, ffmpeg }))
  }

  beforeEach(() => answer())
  const env = {
    HOME: home,
    USERPROFILE: home,
    NUPHOS_SESSION_HOME: join(home, 'session'),
    PATH: `${join(home, 'bin')}:/usr/bin:/bin`,
  }
  const run = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(node, [script, ...args], { encoding: 'utf8', env })

    return { status, stdout, stderr }
  }

  test.each([
    [['edit', 'talk.mp4'], 'use: run.mjs'],
    [['--folder', join(home, 'gone'), 'edit'], 'is not a folder'],
    [['--folder', home, 'edit', 'videos/talk.mp4'], 'holds more than videos'],
    [['--folder', '/', 'edit'], 'holds more than videos'],
    [['--folder', videos, 'setup', 'speech'], 'not a command this skill runs'],
    [['--folder', videos, 'mcp'], 'not a command this skill runs'],
    [['--folder', videos, 'provider/hyperframes'], 'not a command this skill runs'],
    [['--folder', videos, 'edit', 'talk.mp4', '-o', 'b.mp4', '--overwrite'], 'never replaces'],
    [['--folder', videos, 'edit', 'talk.mp4', '-o', 'b.mp4', '--overw'], 'never replaces'],
  ])('refuses %p', (args, message) => {
    const { status, stderr } = run(...args)

    expect(stderr).toContain(message)
    expect(status).toBe(1)
  })
  const began = join(videos, 'began')
  const editor = (script: string) => {
    const program = join(programs, 'video', 'program', '5.6.11')

    rmSync(began, { force: true })
    for (const folder of [join(home, 'bin'), program]) mkdirSync(folder, { recursive: true })
    for (const name of ['ffmpeg', 'ffprobe'])
      writeFileSync(join(home, 'bin', name), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    writeFileSync(join(program, 'ffmpeg-skill'), `#!/bin/sh\necho $$ >> began\n${script}\n`, {
      mode: 0o755,
    })
  }
  const begun = async () => {
    while (!existsSync(began)) await Bun.sleep(50)

    return Number(readFileSync(began, 'utf8'))
  }
  /** The processes Windows ends with a command: those it started, and those they started. */
  const tree = (pid: number): number[] => [
    pid,
    ...readdirSync('/proc')
      .filter((name) => /^\d+$/u.test(name))
      .filter((name) => {
        try {
          return (
            readFileSync(`/proc/${name}/stat`, 'utf8').split(') ')[1]?.split(' ')[1] === `${pid}`
          )
        } catch {
          return false
        }
      })
      .flatMap((name) => tree(Number(name))),
  ]
  const linux = test.skipIf(process.platform !== 'linux')
  const call = ['--folder', videos, 'edit', 'talk.mp4', '-o', 'b.mp4']

  // Mexerica stops a computer's command after 30 seconds, with everything it started.
  linux(
    'an edit outlives the command that asked for it, and the same command brings its result once',
    async () => {
      editor('sleep 2\necho made "$4"\nexit 3')
      const first = spawn(node, [script, ...call], { env, detached: true, stdio: 'ignore' })

      await begun()
      process.kill(-first.pid!, 'SIGKILL')

      expect(run(...call)).toMatchObject({ status: 3, stdout: 'made b.mp4\n' })
      expect(readFileSync(began, 'utf8').trim().split('\n')).toHaveLength(1)
    },
  )

  linux.each([
    ['the person stops the answer', () => rmSync(turn)],
    ['the app closes', () => answer(spawnSync(node, ['-e', '']).pid)],
  ])(
    'when %s, the edit no command waits for ends and leaves nothing half done',
    async (_, stop) => {
      editor(
        'touch ".b.ffskill-out$$.mp4" .other.ffskill-out1.mp4\nsleep 60 & echo $! > child\nwait',
      )
      const first = spawn(node, [script, ...call], { env, detached: true, stdio: 'ignore' })
      const pid = await begun()

      while (!existsSync(join(videos, 'child'))) await Bun.sleep(50)
      for (const one of tree(first.pid!)) process.kill(one, 'SIGKILL')
      stop()
      const stopped = Date.now()
      const gone = (id: number) => {
        try {
          return !process.kill(id, 0)
        } catch {
          return true
        }
      }

      while (!gone(pid) || readdirSync(join(programs, 'video', 'jobs')).length > 0) {
        expect(Date.now() - stopped).toBeLessThan(4000)
        await Bun.sleep(50)
      }
      expect(gone(Number(readFileSync(join(videos, 'child'), 'utf8')))).toBe(true)
      expect(readdirSync(videos).filter((name) => name.includes('ffskill'))).toEqual([
        '.other.ffskill-out1.mp4',
      ])
      rmSync(join(videos, 'child'))
      // The next answer starts it anew.
      answer()
      editor('exit 0')
      expect(run(...call).status).toBe(0)
    },
  )

  linux('a folder that stopped work left behind does not hold the same command', () => {
    editor('exit 0')
    const id = createHash('sha256')
      .update(JSON.stringify(['edit', realpathSync(videos), ...call.slice(2)]))
      .digest('hex')
      .slice(0, 16)
    const left = join(programs, 'video', 'jobs', id)

    mkdirSync(left, { recursive: true })
    utimesSync(left, 1, 1)
    const asked = Date.now()

    expect(run(...call).status).toBe(0)
    expect(Date.now() - asked).toBeLessThan(5000)
    expect(existsSync(left)).toBe(false)
  })

  test('without an answer that Stop can reach, nothing starts', () => {
    rmSync(turn)
    expect(run(...call)).toMatchObject({ status: 1, stdout: '' })
    expect(run(...call).stderr).toContain('Stop could not reach this work')
  })

  test('the work it starts by itself keeps to the same rules', () => {
    const job = join(programs, 'video', 'jobs', 'a')
    const work = (...args: string[]) => {
      mkdirSync(job, { recursive: true })

      return run('job', turn, job, 'edit', ...args).stderr
    }

    expect(work(videos, 'mcp')).toContain('not a command this skill runs')
    expect(work(home, 'edit')).toContain('holds more than videos')
  })
})
