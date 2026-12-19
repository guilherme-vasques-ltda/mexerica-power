import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'bun:test'

import { POST_TOOL_RULE_CATALOG, POST_TOOL_RULE_IDS } from './catalog'
import { evaluatePostToolEvent } from './evaluator'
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

  test('sanitizeHint strips control chars, collapses newlines, and clips to 240 chars', () => {
    const dirty = 'Line 1\r\nLine 2\t\x00\x1b[31m\x7f\u0085Line 3'
    const clean = sanitizeHint(dirty)

    expect(clean).toBe('Line 1 Line 2 [31mLine 3')
    expect(clean.includes('\n')).toBe(false)
    expect(clean.includes('\r')).toBe(false)

    const longInput = `prefix ${'a'.repeat(400)}`
    const clipped = sanitizeHint(longInput)

    expect(clipped.length).toBeLessThanOrEqual(MAX_HINT_CHARS)
  })
})

describe('built-in declarative post-tool rules', () => {
  test('file_syntax_json passes valid JSON and warns on invalid JSON write', () => {
    const config: PostToolConfig = {
      ...DEFAULT_POST_TOOL_CONFIG,
      enabledRules: ['file_syntax_json'],
    }

    const okResult = evaluatePostToolEvent(
      { toolName: 'write_file', path: 'dir/config.json', content: '{"ok":true}', ok: true },
      config,
    )

    expect(okResult.hints).toEqual([])

    const badResult = evaluatePostToolEvent(
      { toolName: 'edit_file', path: 'dir/config.json', content: '{"ok":}', ok: true },
      config,
    )

    expect(badResult.hints).toHaveLength(1)
    expect(badResult.hints[0]?.ruleId).toBe('file_syntax_json')
    expect(badResult.hints[0]?.severity).toBe('warning')
    expect(badResult.hints[0]?.message).toContain('Invalid JSON in config.json')

    const readIgnored = evaluatePostToolEvent(
      { toolName: 'read_file', path: 'dir/config.json', content: '{bad', ok: true },
      config,
    )

    expect(readIgnored.hints).toEqual([])
  })

  test('file_syntax_yaml passes valid YAML, flags invalid YAML, and handles alias bombs and deep nesting safely', () => {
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
    expect(bombResult.hints[0]?.message.length).toBeLessThanOrEqual(MAX_HINT_CHARS)

    const deeplyNested = `${'['.repeat(120)}${']'.repeat(120)}`
    const nestedResult = evaluatePostToolEvent(
      { toolName: 'write_file', path: 'nested.yaml', content: deeplyNested, ok: true },
      config,
    )

    expect(nestedResult.hints).toEqual([])
  })

  test('skill_frontmatter validates SKILL.md frontmatter name and description length', () => {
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

    const missingName = evaluatePostToolEvent(
      {
        toolName: 'write_file',
        path: 'SKILL.md',
        content: '---\ndescription: ok\n---\n',
        ok: true,
      },
      config,
    )

    expect(missingName.hints[0]?.message).toContain('"name"')
  })

  test('placeholder_leak flags deliverables only and handles edge cases cleanly', () => {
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
        toolName: 'edit_file',
        path: 'export.csv',
        content: 'name,val\nfoo,FIXME: check\n',
        ok: true,
      },
      config,
    )

    expect(csvFlagged.hints).toHaveLength(1)

    const codeFileIgnored = evaluatePostToolEvent(
      {
        toolName: 'write_file',
        path: 'src/app.ts',
        content: '// TODO: refactor later\n',
        ok: true,
      },
      config,
    )

    expect(codeFileIgnored.hints).toEqual([])
  })

  test('recurring_error_hint progresses error counts and emits once repeatThreshold is reached', () => {
    const config: PostToolConfig = {
      enabledRules: ['recurring_error_hint'],
      repeatThreshold: 2,
      maxHintsPerTurn: 3,
    }

    const first = evaluatePostToolEvent(
      { toolName: 'read_file', ok: false, errorText: 'ENOENT: no such file or directory' },
      config,
    )

    expect(first.nextErrorCounts.not_found).toBe(1)
    expect(first.hints).toEqual([])

    const second = evaluatePostToolEvent(
      {
        toolName: 'read_file',
        ok: false,
        errorText: 'Cannot find requested file',
        priorErrorCounts: first.nextErrorCounts,
      },
      config,
    )

    expect(second.nextErrorCounts.not_found).toBe(2)
    expect(second.hints).toHaveLength(1)
    expect(second.hints[0]).toMatchObject({
      ruleId: 'recurring_error_hint',
      category: 'not_found',
      repeatCount: 2,
    })

    const timeoutFirst = evaluatePostToolEvent(
      {
        toolName: 'fetch',
        ok: false,
        errorText: 'Request timed out after 30s',
        priorErrorCounts: second.nextErrorCounts,
      },
      config,
    )

    expect(timeoutFirst.nextErrorCounts.timeout).toBe(1)
    expect(timeoutFirst.nextErrorCounts.not_found).toBe(2)
    expect(timeoutFirst.hints).toEqual([])
  })

  test('skips oversized content fail-open and enforces maxHintsPerTurn cap', () => {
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
