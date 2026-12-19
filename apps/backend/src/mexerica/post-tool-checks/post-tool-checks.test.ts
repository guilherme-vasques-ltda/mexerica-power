import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'bun:test'

import { POST_TOOL_RULE_CATALOG, POST_TOOL_RULE_IDS } from './catalog'
import { evaluatePostToolEvent, fileBasename } from './evaluator'
import {
  DEFAULT_POST_TOOL_CONFIG,
  MAX_CONTENT_BYTES,
  MAX_HINT_CHARS,
  postToolConfigSchema,
  postToolEventSchema,
  sanitizeHint,
} from './policy'

import type { PostToolConfig } from './policy'

const allEnabled: PostToolConfig = {
  enabledRules: [...POST_TOOL_RULE_IDS],
  repeatThreshold: 2,
  maxHintsPerTurn: 5,
}

describe('post-tool-checks policy and catalog', () => {
  test('catalog exposes the closed allowlist of 5 declarative rules', () => {
    expect(POST_TOOL_RULE_CATALOG.map((entry) => entry.id)).toEqual([...POST_TOOL_RULE_IDS])
    expect(POST_TOOL_RULE_CATALOG).toHaveLength(5)
    for (const entry of POST_TOOL_RULE_CATALOG) {
      expect(entry.title.length).toBeGreaterThan(0)
      expect(entry.description.length).toBeGreaterThan(0)
      expect(entry.triggers.length).toBeGreaterThan(0)
    }
  })

  test('defaults to opt-in (no rules enabled) and rejects unknown or duplicate rule IDs', () => {
    expect(postToolConfigSchema.parse({})).toEqual(DEFAULT_POST_TOOL_CONFIG)
    expect(DEFAULT_POST_TOOL_CONFIG.enabledRules).toEqual([])

    for (const invalid of [
      { enabledRules: ['shell_exec'] },
      { enabledRules: ['file_syntax_json', 'eval("1")'] },
      { enabledRules: ['file_syntax_json', 'file_syntax_json'] },
      { enabledRules: [], repeatThreshold: 0 },
      { enabledRules: [], repeatThreshold: 6 },
      { enabledRules: [], maxHintsPerTurn: 0 },
      { enabledRules: [], maxHintsPerTurn: 6 },
      { enabledRules: [], command: 'echo hi' },
    ]) {
      expect(postToolConfigSchema.safeParse(invalid).success).toBe(false)
    }
  })

  test('rejects unknown priorErrorCounts keys and malformed events', () => {
    expect(
      postToolEventSchema.safeParse({
        toolName: 'write_file',
        ok: true,
        priorErrorCounts: { unknown_category: 1 },
      }).success,
    ).toBe(false)
    expect(postToolEventSchema.safeParse({ toolName: '   ', ok: true }).success).toBe(false)
  })

  test('sanitizeHint and fileBasename strip ANSI CSI/OSC, bidi/format chars, line separators, and preserve surrogate pairs', () => {
    const dirty =
      '\x1b[31mRed\x1b[0m\x1b]0;Window Title\x07\x1b]8;;https://evil.test\x1b\\Link\x1b]8;;\x1b\\' +
      ' \u202eBidi\u200bZero\u2066Iso\u2069\ufeff\u2028Sep1\u2029Sep2\r\nLine3\t\x00\x7f'
    const clean = sanitizeHint(dirty)

    expect(clean).toBe('RedLink BidiZeroIso Sep1 Sep2 Line3')
    expect(clean).not.toContain('\x1b')
    expect(clean).not.toContain('\u202e')
    expect(clean).not.toContain('\u200b')
    expect(clean).not.toContain('\u2028')
    expect(clean).not.toContain('\u2029')

    expect(fileBasename('dir/\u202e\x1b[31mreport\u200b\x1b[0m.json')).toBe('report.json')

    const boundaryEmoji = `${'a'.repeat(MAX_HINT_CHARS - 1)}🚀`
    const clipped = sanitizeHint(boundaryEmoji)

    expect(clipped).toBe('a'.repeat(MAX_HINT_CHARS - 1))
    expect(clipped.length).toBeLessThanOrEqual(MAX_HINT_CHARS)
    const lastCode = clipped.charCodeAt(clipped.length - 1)

    expect(lastCode < 0xd800 || lastCode > 0xdbff).toBe(true)

    const fitsEmoji = `${'a'.repeat(MAX_HINT_CHARS - 2)}🚀`

    expect(sanitizeHint(fitsEmoji)).toBe(fitsEmoji)
  })
})

describe('built-in declarative post-tool rules', () => {
  test('file_syntax_json passes valid JSON, returns generic error on invalid JSON, and ignores non-write tools', () => {
    const config: PostToolConfig = {
      ...DEFAULT_POST_TOOL_CONFIG,
      enabledRules: ['file_syntax_json'],
    }

    expect(
      evaluatePostToolEvent(
        { toolName: 'write_file', path: 'dir/config.json', content: '{"ok":true}', ok: true },
        config,
      ).hints,
    ).toEqual([])

    const badResult = evaluatePostToolEvent(
      { toolName: 'create_file', path: 'dir/config.json', content: '{"secret":"abc":}', ok: true },
      config,
    )

    expect(badResult.hints).toHaveLength(1)
    expect(badResult.hints[0]?.ruleId).toBe('file_syntax_json')
    expect(badResult.hints[0]?.severity).toBe('warning')
    expect(badResult.hints[0]?.message).toContain('Invalid JSON syntax in config.json')
    expect(badResult.hints[0]?.message).not.toContain('secret')

    for (const toolName of ['read_file', 'credit_card_lookup', 'edit_file']) {
      expect(
        evaluatePostToolEvent(
          { toolName, path: 'dir/config.json', content: '{bad', ok: true },
          config,
        ).hints,
      ).toEqual([])
    }
  })

  test('file_syntax_yaml handles invalid YAML, alias bombs, and block/flow nesting DoS payloads safely', () => {
    const config: PostToolConfig = {
      ...DEFAULT_POST_TOOL_CONFIG,
      enabledRules: ['file_syntax_yaml'],
    }

    expect(
      evaluatePostToolEvent(
        {
          toolName: 'write_file',
          path: 'deploy.yaml',
          content: 'name: app\nreplicas: 2\n',
          ok: true,
        },
        config,
      ).hints,
    ).toEqual([])

    const invalidYaml = evaluatePostToolEvent(
      { toolName: 'write_file', path: 'deploy.yml', content: 'a: [1, 2\nb: 3', ok: true },
      config,
    )

    expect(invalidYaml.hints).toHaveLength(1)
    expect(invalidYaml.hints[0]?.ruleId).toBe('file_syntax_yaml')
    expect(invalidYaml.hints[0]?.severity).toBe('warning')
    expect(invalidYaml.hints[0]?.message).toContain('Invalid YAML syntax in deploy.yml')

    const aliasBomb = [
      'a: &a [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]',
      'b: &b [*a, *a, *a, *a, *a]',
      'c: &c [*b, *b, *b, *b, *b]',
      'd: &d [*c, *c, *c, *c, *c]',
    ].join('\n')
    const bombResult = evaluatePostToolEvent(
      { toolName: 'write_file', path: 'bomb.yaml', content: aliasBomb, ok: true },
      config,
    )

    expect(bombResult.hints).toHaveLength(1)
    expect(bombResult.hints[0]?.ruleId).toBe('file_syntax_yaml')

    const start = performance.now()

    for (const payload of [
      `${'- '.repeat(20_000)}x`,
      `${'? '.repeat(20_000)}x`,
      `${'- '.repeat(80)}x`,
      `${'? '.repeat(80)}x`,
      `${'['.repeat(120)}${']'.repeat(120)}`,
    ]) {
      const skipped = evaluatePostToolEvent(
        { toolName: 'write_file', path: 'deep.yaml', content: payload, ok: true },
        config,
      )

      expect(skipped.hints).toEqual([])
    }
    expect(performance.now() - start).toBeLessThan(500)

    expect(
      evaluatePostToolEvent(
        { toolName: 'credit_card_lookup', path: 'deploy.yaml', content: 'a: [1, 2', ok: true },
        config,
      ).hints,
    ).toEqual([])
  })

  test('skill_frontmatter validates SKILL.md and skips block-nested frontmatter fail-open', () => {
    const config: PostToolConfig = {
      ...DEFAULT_POST_TOOL_CONFIG,
      enabledRules: ['skill_frontmatter'],
    }
    const validSkill = '---\nname: sample-skill\ndescription: Concise summary.\n---\n\n# Body\n'

    expect(
      evaluatePostToolEvent(
        { toolName: 'write_file', path: 'skills/sample/SKILL.md', content: validSkill, ok: true },
        config,
      ).hints,
    ).toEqual([])

    const missingFrontmatter = evaluatePostToolEvent(
      { toolName: 'write_file', path: 'SKILL.md', content: '# No frontmatter\n', ok: true },
      config,
    )

    expect(missingFrontmatter.hints[0]?.ruleId).toBe('skill_frontmatter')
    expect(missingFrontmatter.hints[0]?.message).toContain('missing YAML frontmatter')

    const tooLongDesc = `---\nname: sample\ndescription: ${'x'.repeat(101)}\n---\n`
    const longResult = evaluatePostToolEvent(
      { toolName: 'write_file', path: 'skills/sample/SKILL.md', content: tooLongDesc, ok: true },
      config,
    )

    expect(longResult.hints[0]?.ruleId).toBe('skill_frontmatter')
    expect(longResult.hints[0]?.message).toContain('100 characters or fewer')

    const start = performance.now()

    for (const payload of [
      `${'- '.repeat(20_000)}x`,
      `${'? '.repeat(20_000)}x`,
      `${'- '.repeat(80)}x`,
    ]) {
      const result = evaluatePostToolEvent(
        {
          toolName: 'write_file',
          path: 'skills/sample/SKILL.md',
          content: `---\n${payload}\n---\n`,
          ok: true,
        },
        config,
      )

      expect(result.hints).toEqual([])
    }
    expect(performance.now() - start).toBeLessThan(500)

    expect(
      evaluatePostToolEvent(
        { toolName: 'credit_card_lookup', path: 'SKILL.md', content: '# Missing', ok: true },
        config,
      ).hints,
    ).toEqual([])
  })

  test('placeholder_leak flags deliverables only and ignores unrelated tools and code files', () => {
    const config: PostToolConfig = {
      ...DEFAULT_POST_TOOL_CONFIG,
      enabledRules: ['placeholder_leak'],
    }

    expect(
      evaluatePostToolEvent(
        { toolName: 'write_file', path: 'report.md', content: 'Final summary ready.', ok: true },
        config,
      ).hints,
    ).toEqual([])

    const flagged = evaluatePostToolEvent(
      {
        toolName: 'write_file',
        path: 'report.md',
        content: 'Intro\nTODO: add numbers\n[INSERT CLIENT NAME]\n{{PLACEHOLDER}}\n',
        ok: true,
      },
      config,
    )

    expect(flagged.hints).toHaveLength(1)
    expect(flagged.hints[0]?.ruleId).toBe('placeholder_leak')
    expect(flagged.hints[0]?.message).toContain('TODO:')
    expect(flagged.hints[0]?.message).toContain('[INSERT ')
    expect(flagged.hints[0]?.message).toContain('{{placeholder}}')

    const csvFlagged = evaluatePostToolEvent(
      {
        toolName: 'save_file',
        path: 'export.csv',
        content: 'name,val\nfoo,FIXME: check\n',
        ok: true,
      },
      config,
    )

    expect(csvFlagged.hints).toHaveLength(1)

    expect(
      evaluatePostToolEvent(
        {
          toolName: 'write_file',
          path: 'src/app.ts',
          content: '// TODO: refactor later\n',
          ok: true,
        },
        config,
      ).hints,
    ).toEqual([])
  })

  test('recurring_error_hint progresses counts and avoids false-positive --timeout flags', () => {
    const config: PostToolConfig = {
      enabledRules: ['recurring_error_hint'],
      repeatThreshold: 2,
      maxHintsPerTurn: 3,
    }

    const flagError = evaluatePostToolEvent(
      { toolName: 'bash', ok: false, errorText: 'unknown option --timeout' },
      config,
    )

    expect(flagError.nextErrorCounts.timeout).toBe(0)
    expect(flagError.hints).toEqual([])

    const timeoutFirst = evaluatePostToolEvent(
      { toolName: 'fetch', ok: false, errorText: 'request timed out after 30s' },
      config,
    )

    expect(timeoutFirst.nextErrorCounts.timeout).toBe(1)
    expect(timeoutFirst.hints).toEqual([])

    const timeoutSecond = evaluatePostToolEvent(
      {
        toolName: 'fetch',
        ok: false,
        errorText: 'request timed out',
        priorErrorCounts: timeoutFirst.nextErrorCounts,
      },
      config,
    )

    expect(timeoutSecond.nextErrorCounts.timeout).toBe(2)
    expect(timeoutSecond.hints).toHaveLength(1)
    expect(timeoutSecond.hints[0]).toMatchObject({
      ruleId: 'recurring_error_hint',
      category: 'timeout',
      repeatCount: 2,
    })

    const notFoundFirst = evaluatePostToolEvent(
      {
        toolName: 'read_file',
        ok: false,
        errorText: 'ENOENT: no such file',
        priorErrorCounts: timeoutSecond.nextErrorCounts,
      },
      config,
    )

    expect(notFoundFirst.nextErrorCounts.not_found).toBe(1)
    expect(notFoundFirst.nextErrorCounts.timeout).toBe(2)
    expect(notFoundFirst.hints).toEqual([])
  })

  test('skips oversized content fail-open and enforces maxHintsPerTurn cap without losing error counts', () => {
    const oversized = `{${' '.repeat(MAX_CONTENT_BYTES + 10)}`
    const oversizedResult = evaluatePostToolEvent(
      { toolName: 'write_file', path: 'huge.json', content: oversized, ok: true },
      allEnabled,
    )

    expect(oversizedResult.hints).toEqual([])

    const capped = evaluatePostToolEvent(
      {
        toolName: 'write_file',
        path: 'SKILL.md',
        content: '# Missing frontmatter\nTODO: finish this\n',
        ok: true,
      },
      {
        enabledRules: ['skill_frontmatter', 'placeholder_leak'],
        repeatThreshold: 2,
        maxHintsPerTurn: 1,
      },
    )

    expect(capped.hints).toHaveLength(1)
    expect(capped.hints[0]?.ruleId).toBe('skill_frontmatter')
  })
})

describe('security regression: project hooks stay disabled', () => {
  test('project-instructions.mjs remains untouched and does not load project hooks', () => {
    const fileUrl = new URL(
      '../../../../runtime/image/claude-agent-acp/project-instructions.mjs',
      import.meta.url,
    )
    const source = readFileSync(fileUrl, 'utf8')

    expect(source).toContain("nuphosProjectJoin(cwd, 'CLAUDE.md')")
    expect(source).toContain(
      'Project settings (hooks, MCP servers, env, permissions) are not loaded',
    )
    expect(source).not.toContain('settings.json')
    expect(source).not.toContain('child_process')
    expect(source).not.toContain('eval(')
  })
})
