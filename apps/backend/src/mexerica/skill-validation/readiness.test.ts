import { describe, expect, test } from 'bun:test'

import { checkSkillReadiness, MAX_SKILL_DESCRIPTION_LENGTH } from './readiness'

const files = (...entries: [string, string | Uint8Array][]) =>
  new Map<string, Uint8Array>(entries.map(([path, body]) => [path, Buffer.from(body)]))

const skillMd = (name: string, description: string, body = 'Follow the steps.') =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`

describe('checkSkillReadiness', () => {
  test('returns no warnings when frontmatter, description length and referenced scripts are valid', () => {
    const md = skillMd(
      'deploy',
      'a'.repeat(MAX_SKILL_DESCRIPTION_LENGTH),
      [
        'Run `scripts/run.sh`, `./scripts/helper.py`, and `skills/deploy/scripts/nested/check.sh`.',
        'Set `SCRIPT=scripts/run.sh` before running.',
      ].join('\n'),
    )
    const warnings = checkSkillReadiness(
      files(
        ['SKILL.md', md],
        ['scripts/run.sh', '#!/bin/sh\necho ok\n'],
        ['scripts/helper.py', 'print(1)\n'],
        ['scripts/nested/check.sh', '#!/bin/sh\ntrue\n'],
      ),
      { sourcePath: 'skills/deploy' },
    )

    expect(warnings).toEqual([])
  })

  test('warns on missing, unclosed, empty or invalid YAML frontmatter', () => {
    expect(checkSkillReadiness(files(['SKILL.md', '# Plain markdown']))).toMatchObject([
      { code: 'missing_frontmatter' },
    ])
    expect(
      checkSkillReadiness(files(['SKILL.md', '---\nname: open\ndescription: unclosed\n'])),
    ).toMatchObject([{ code: 'missing_frontmatter' }])
    expect(checkSkillReadiness(files(['SKILL.md', '---\nname: [broken\n---\nBody']))).toMatchObject(
      [{ code: 'invalid_frontmatter' }],
    )
    expect(checkSkillReadiness(files(['SKILL.md', '---\n- item\n---\nBody']))).toMatchObject([
      { code: 'invalid_frontmatter' },
    ])
    expect(checkSkillReadiness(files(['SKILL.md', '---\n---\nBody'])).map((w) => w.code)).toEqual([
      'missing_name',
      'missing_description',
    ])
  })

  test('checks name and description presence, non-string types and folder name match', () => {
    const missingName = checkSkillReadiness(
      files(['SKILL.md', '---\ndescription: Only description\n---\nBody']),
      { sourcePath: 'notes' },
    )

    expect(missingName.map((w) => w.code)).toEqual(['missing_name'])

    const missingDescription = checkSkillReadiness(
      files(['SKILL.md', '---\nname: notes\n---\nBody']),
      { sourcePath: 'notes' },
    )

    expect(missingDescription.map((w) => w.code)).toEqual(['missing_description'])

    const nonString = checkSkillReadiness(
      files(['SKILL.md', '---\nname: 123\ndescription: true\n---\nBody']),
      { sourcePath: 'notes' },
    )

    expect(nonString).toEqual([
      { code: 'missing_name', message: 'SKILL.md frontmatter name must be a string.' },
      {
        code: 'missing_description',
        message: 'SKILL.md frontmatter description must be a string.',
      },
    ])

    const mismatch = checkSkillReadiness(files(['SKILL.md', skillMd('other-name', 'Short')]), {
      sourcePath: 'skills/actual-folder/',
    })

    expect(mismatch).toMatchObject([{ code: 'name_mismatch' }])

    // Root or unknown sourcePath skips folder comparison.
    expect(checkSkillReadiness(files(['SKILL.md', skillMd('root-skill', 'Short')]))).toEqual([])
    expect(
      checkSkillReadiness(files(['SKILL.md', skillMd('root-skill', 'Short')]), { sourcePath: '' }),
    ).toEqual([])
  })

  test('handles CRLF, UTF-8 BOM and trailing whitespace on frontmatter delimiters', () => {
    const crlf =
      '\uFEFF---  \r\nname: notes\r\ndescription: Short notes helper\r\n---\t \r\n\r\nBody\r\n'
    const warnings = checkSkillReadiness(files(['SKILL.md', crlf]), { sourcePath: 'notes' })

    expect(warnings).toEqual([])
  })

  test('warns when description exceeds 100 characters', () => {
    const exact = checkSkillReadiness(
      files(['SKILL.md', skillMd('ok', 'x'.repeat(MAX_SKILL_DESCRIPTION_LENGTH))]),
      { sourcePath: 'ok' },
    )
    const over = checkSkillReadiness(
      files(['SKILL.md', skillMd('long', 'x'.repeat(MAX_SKILL_DESCRIPTION_LENGTH + 1))]),
      { sourcePath: 'long' },
    )

    expect(exact).toEqual([])
    expect(over).toMatchObject([{ code: 'description_too_long' }])
  })

  test('warns on missing auxiliary scripts and deduplicates repeated references', () => {
    const body = [
      'Run scripts/missing.sh and again `scripts/missing.sh`.',
      'Also call ./scripts/helper.py or [link](scripts/linked.py#L10).',
      'Use SCRIPT=skills/deploy/scripts/nested/env.sh.',
      'See scripts/colon.sh:',
    ].join('\n')
    const warnings = checkSkillReadiness(files(['SKILL.md', skillMd('deploy', 'Short', body)]), {
      sourcePath: 'skills/deploy',
    })

    expect(warnings.map((w) => [w.code, w.path])).toEqual([
      ['missing_script', 'scripts/missing.sh'],
      ['missing_script', 'scripts/helper.py'],
      ['missing_script', 'scripts/linked.py'],
      ['missing_script', 'scripts/nested/env.sh'],
      ['missing_script', 'scripts/colon.sh'],
    ])
  })

  test('ignores external URLs, paths outside the skill, other skills and placeholders', () => {
    const body = [
      'Docs: https://example.com/org/repo/scripts/install.sh and http://localhost/scripts/dev.sh',
      'System paths: /usr/local/scripts/run.sh, /scripts/boot.sh, ~/scripts/local.sh, ../scripts/up.sh',
      'Project path: apps/backend/scripts/upload-skills.ts',
      'Other skill: bash skills/aws/scripts/setup-credentials.sh',
      'Placeholders: scripts/<name>, scripts/<file>.sh, scripts/*, scripts/*.py, scripts/..., scripts/…',
      'Vars and globs: scripts/$SCRIPT, scripts/${SCRIPT}, scripts/{name}.sh, scripts/[name].sh, scripts/run?.sh',
      'Directories only: scripts/ and scripts/utils/',
    ].join('\n')
    const warnings = checkSkillReadiness(files(['SKILL.md', skillMd('deploy', 'Short', body)]), {
      sourcePath: 'skills/deploy',
    })

    expect(warnings).toEqual([])
  })

  test('checks missing scripts even when frontmatter is absent, and ignores missing/unreadable SKILL.md', () => {
    const noFrontmatter = checkSkillReadiness(files(['SKILL.md', 'Run scripts/run.sh']))

    expect(noFrontmatter.map((w) => w.code)).toEqual(['missing_frontmatter', 'missing_script'])
    expect(checkSkillReadiness(files(['scripts/run.sh', 'echo 1']))).toEqual([])
    expect(checkSkillReadiness(files(['SKILL.md', Uint8Array.of(0xff)]))).toEqual([])
  })
})
