import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

// The word is switched to the brand name in the text a person reads: `t()` in the
// window and in the main process, `brandText()` or `BRAND_NAME` where a text is not
// translated. A visible text that skips all three shows the upstream product word.
// A text that is not for a person stays as it is, and is listed here with the reason.
const PRODUCT_WORD = /(?<![\w.-])Nuphos(?![\w-]|\.\w)/

const desktop = fileURLToPath(new URL('../../', import.meta.url))

const KEPT: { file: string; text: string; reason: string }[] = [
  {
    file: 'src/components/agent/panel/textUtils.ts',
    text: 'The user selected this local file path',
    reason: 'instruction to the agent',
  },
  {
    file: 'src/components/agent/panel/voiceDictation.ts',
    text: 'Nuphos, Claude Code',
    reason: 'word list that helps speech recognition',
  },
  { file: 'src/lib/cloudCli.ts', text: '', reason: 'prompt sent to the agent' },
  { file: 'src/lib/monitoringWatch.ts', text: 'Nuphos.', reason: 'prompt sent to the agent' },
  {
    file: 'src/views/cloud/ErrorBlock.tsx',
    text: 'Please diagnose',
    reason: 'prompt sent to the agent',
  },
  { file: 'src/views/cloud/cloud-run.tsx', text: '', reason: 'prompt sent to the agent' },
  {
    file: 'src/views/bind-account/azure-console.ts',
    text: 'Nuphos',
    reason: 'name of a resource in the customer cloud account',
  },
  {
    file: 'src/views/bind-account/tencent.tsx',
    text: 'qcs::cam::uin',
    reason: 'example of a role name in the customer cloud account',
  },
  {
    file: 'electron/agent-chat-skill.ts',
    text: '',
    reason: 'skill read by other agents, tied to the nuphos:// link',
  },
  {
    file: 'electron/agent-chat-skill/content-open-in-nuphos.ts',
    text: '',
    reason: 'skill read by other agents, tied to the nuphos:// link',
  },
  {
    file: 'electron/local-terminal.ts',
    text: 'Nuphos',
    reason: 'TERM_PROGRAM value read by programs',
  },
  {
    file: 'electron/main/env.ts',
    text: '',
    reason: 'PRODUCT_NAME and APP_NAME name folders and the profile',
  },
  {
    file: 'electron/main/local-runtime/config.ts',
    text: 'Nuphos Desktop',
    reason: 'runtime label sent to the backend',
  },
  {
    file: 'electron/main/local-runtime/custom-provider-codex.ts',
    text: '',
    reason: 'markers found again in the Codex config file',
  },
  {
    file: 'electron/main/local-runtime/browser-tabs.ts',
    text: 'Nuphos Desktop',
    reason: 'tool name written in the HAR file',
  },
  {
    file: 'electron/main/local-runtime/browser-view.ts',
    text: 'Nuphos tab',
    reason: 'session name the screen server reports',
  },
  {
    file: 'electron/main/local-runtime/webm.ts',
    text: 'Nuphos',
    reason: 'muxer name inside the video file',
  },
  {
    file: 'electron/main/local-runtime/index.ts',
    text: 'Development builds',
    reason: 'error of development builds only',
  },
  {
    file: 'electron/main/local-runtime/cli-auto-update.ts',
    text: '',
    reason: 'log line of the CLI (MEP-9)',
  },
  {
    file: 'src/views/bind-account/submit-cloud.ts',
    text: 'roleName/Nuphos',
    reason: 'example of the cloud role name the backend creates, which keeps the upstream name',
  },
  { file: 'electron/main/local-runtime/cli-browser.ts', text: '', reason: 'CLI text (MEP-9)' },
  { file: 'electron/main/local-runtime/cli-host.ts', text: '', reason: 'CLI text (MEP-9)' },
  { file: 'electron/main/local-runtime/cli-sign-in.ts', text: '', reason: 'CLI text (MEP-9)' },
  {
    file: 'electron/main/ssh-join-core.ts',
    text: '',
    reason: 'script run on the remote machine with the CLI (MEP-9)',
  },
]

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (['node_modules', 'dist', 'release', 'locales'].includes(entry.name)) return []
    const path = join(dir, entry.name)

    if (entry.isDirectory()) return sources(path)

    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

function unmarkedIn(text: string, path = 'source.tsx'): string[] {
  if (!text.includes('Nuphos')) return []
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    const shown =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
        ? node.text
        : null

    if (shown !== null && PRODUCT_WORD.test(shown)) {
      let child: ts.Node = node
      let up: ts.Node | undefined = node.parent
      let marked = false

      while (up && !marked) {
        marked =
          ts.isCallExpression(up) &&
          up.arguments[0] === child &&
          ['t', 'brandText'].includes(up.expression.getText(file))
        child = up
        up = up.parent
      }
      if (!marked) found.push(shown.trim())
    }
    ts.forEachChild(node, visit)
  }

  visit(file)

  return found
}

function unmarked(path: string): string[] {
  return unmarkedIn(readFileSync(path, 'utf8'), path)
}

test('only the template passed to t() counts as branded', () => {
  assert.deepEqual(unmarkedIn("t('Open Nuphos')"), [])
  assert.deepEqual(unmarkedIn('brandText(`Open Nuphos`)'), [])
  assert.deepEqual(unmarkedIn("t('Open {app}', { app: 'Nuphos' })"), ['Nuphos'])
  assert.deepEqual(unmarkedIn("const a = 'Nuphos'"), ['Nuphos'])
})

test('every text with the upstream product word passes through the brand switch', () => {
  const loose: string[] = []

  for (const dir of ['src', 'electron']) {
    for (const path of sources(join(desktop, dir))) {
      const name = relative(desktop, path).split(sep).join('/')

      for (const shown of unmarked(path)) {
        if (!KEPT.some((kept) => kept.file === name && shown.includes(kept.text)))
          loose.push(`${name}: ${shown.slice(0, 80)}`)
      }
    }
  }

  assert.deepEqual(
    loose,
    [],
    'wrap these texts in t() or brandText(), or list them in KEPT with the reason',
  )
})

test('the main process shows the brand name too', async () => {
  const { setMessages, t } = await import('../../electron/main/i18n.ts')

  setMessages({ 'Hide {app}': 'Esconder {app}' })
  assert.equal(t('Notifications are off for Nuphos.'), 'Notifications are off for Mexerica.')
  assert.equal(t('Hide {app}', { app: 'Nuphos' }), 'Esconder Nuphos')
})
