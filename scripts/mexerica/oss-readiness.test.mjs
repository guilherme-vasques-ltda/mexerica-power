// Opaque-box 5-tier E2E test suite verifying Mexerica Power open-source readiness (F1–F18 + Tier 5).
// Uses only Node.js built-ins so it executes deterministically offline on Node 22+ / Node 24.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT_URL = new URL('../../', import.meta.url)
const ROOT_DIR = fileURLToPath(ROOT_URL)

const REPO_SLUG = 'guilherme-vasques-ltda/mexerica-power'
const GHCR_RUNTIME_IMAGE = 'ghcr.io/guilherme-vasques-ltda/mexerica-runtime'
const SECTION_4B_MARKER = 'Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.'
const NOTICE_SEPARATOR = `\n${'-'.repeat(80)}\n`
const APACHE_TERMS_START = 'TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION'
const APACHE_TERMS_END = 'END OF TERMS AND CONDITIONS'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG_IEND_TRAILER = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])
const VALID_PNG_BIT_DEPTHS = new Set([1, 2, 4, 8, 16])
const VALID_PNG_COLOR_TYPES = new Set([0, 2, 3, 4, 6])

const ZEABUR_NOTICE_BLOCK = [
  'Nuphos',
  'Copyright 2026 Zeabur Inc.',
  '',
  'This product includes software developed at Zeabur Inc.',
  '',
  '"Nuphos" and the Nuphos logo are trademarks of Zeabur Inc. The Apache License,',
  'Version 2.0 does not grant permission to use them beyond describing the origin',
  'of this work; TRADEMARK.md spells out what that does and does not cover.',
  '',
  'apps/runtime/openab is vendored from openabdev/openab (via the zeabur/openab',
  'fork) and remains under the MIT License, Copyright (c) 2026 openabdev. See',
  'apps/runtime/openab/LICENSE.',
  '',
  'The macOS and Windows builds of Nuphos Desktop and the macOS builds of the',
  'Nuphos CLI bundle Cua Driver from trycua/cua, under the MIT License, Copyright',
  '(c) 2025 Cua AI, Inc. Its LICENSE and THIRD_PARTY_NOTICES.md ship beside the',
  'binary as cua-driver-LICENSE and cua-driver-THIRD_PARTY_NOTICES.md.',
].join('\n')

const F5_ANDROID_XML_FILES = [
  'apps/android/app/src/main/res/values/strings_widget.xml',
  'apps/android/app/src/main/res/values-es/strings_widget.xml',
  'apps/android/app/src/main/res/values-fr/strings_box.xml',
  'apps/android/app/src/main/res/values-fr/strings_onboarding.xml',
  'apps/android/app/src/main/res/values-fr/strings_widget.xml',
  'apps/android/app/src/main/res/values-in/strings_widget.xml',
  'apps/android/app/src/main/res/values-ja/strings_widget.xml',
  'apps/android/app/src/main/res/values-ko/strings_widget.xml',
  'apps/android/app/src/main/res/values-th/strings_widget.xml',
  'apps/android/app/src/main/res/values-zh-rCN/strings_widget.xml',
  'apps/android/app/src/main/res/values-zh-rTW/strings_widget.xml',
  'apps/android/app/src/main/res/values-fr/strings.xml',
  'apps/android/app/src/main/res/values-fr/strings_agent.xml',
  'apps/android/app/src/main/res/values-fr/strings_box_delete.xml',
  'apps/android/app/src/main/res/values-fr/strings_chat.xml',
  'apps/android/app/src/main/res/values-fr/strings_composer.xml',
  'apps/android/app/src/main/res/values-fr/strings_connectors.xml',
  'apps/android/app/src/main/res/values-fr/strings_conversation_text.xml',
  'apps/android/app/src/main/res/values-fr/strings_profile.xml',
  'apps/android/app/src/main/res/values-fr/strings_shell.xml',
  'apps/android/app/src/main/res/values-fr/strings_store_text.xml',
]

const F5_THIRTY_FILES = [
  'apps/backend/src/lib/mcp/session-servers.ts',
  'apps/backend/src/lib/mcp/team-servers.ts',
  'apps/backend/src/routes/agent/credential-options-extra.ts',
  'apps/backend/src/routes/team-mcp-servers.ts',
  'apps/desktop/src/views/onboarding/tour/claimComputer.ts',
  'apps/runtime/test/runtime-start.test.mjs',
  'apps/android/app/src/main/java/ai/nuphos/android/session/BotShareShortcuts.kt',
  'apps/android/app/src/main/java/ai/nuphos/android/session/OpenQuestions.kt',
  'apps/android/app/src/test/java/ai/nuphos/android/session/BotShareShortcutsTest.kt',
  ...F5_ANDROID_XML_FILES,
]

const NON_COMMENT_EXTENSIONS = new Set([
  '.bmp',
  '.gif',
  '.icns',
  '.ico',
  '.jar',
  '.jpeg',
  '.jpg',
  '.json',
  '.lock',
  '.otf',
  '.pbxproj',
  '.pdf',
  '.png',
  '.svg',
  '.ttf',
  '.webp',
  '.woff',
  '.woff2',
  '.xcstrings',
  '.zip',
])

const NON_COMMENT_BASENAMES = new Set(['DCO', 'LICENSE', 'NOTICE'])
// App Store release text is published verbatim. Its attribution is in NOTICE.
const NON_COMMENT_PATHS = new Set(['apps/ios/whats-new.txt'])

const F6_DELETED_ROOT_ASSETS = [
  'assets/nuphos-banner.jpg',
  'assets/download-app-store.svg',
  'assets/download-macos.svg',
  'assets/follow-x.svg',
  'assets/get-it-on-google-play.png',
  'assets/join-discord.svg',
]

const F7_DELETED_DESKTOP_ASSETS = [
  'apps/desktop/public/nuphos-lockup-light.png',
  'apps/desktop/public/nuphos-lockup-dark.png',
  'apps/desktop/public/app-icons/A.png',
  'apps/desktop/public/app-icons/B1.png',
  'apps/desktop/public/app-icons/B2.png',
  'apps/desktop/public/app-icons/B3.png',
  'apps/desktop/public/app-icons/C1.png',
  'apps/desktop/public/app-icons/C2.png',
  'apps/desktop/public/app-icons/C3.png',
  'apps/desktop/public/app-icons/D1.png',
  'apps/desktop/public/app-icons/D2.png',
  'apps/desktop/public/app-icons/D3.png',
  'apps/desktop/public/app-icons/E1.png',
  'apps/desktop/public/app-icons/E2.png',
  'apps/desktop/public/app-icons/E3.png',
  'apps/desktop/public/app-icons/F1.png',
  'apps/desktop/public/app-icons/F2.png',
  'apps/desktop/public/app-icons/F3.png',
]

const F8_VISUAL_CONTRACT = [
  {
    path: 'brand/assets/logo/06-web-e-redes/github-social-preview-1280x640.png',
    width: 1280,
    height: 640,
    filename: 'github-social-preview-1280x640.png',
  },
  {
    path: 'brand/assets/logo/06-web-e-redes/readme-hero-claro-1280x420.png',
    width: 1280,
    height: 420,
    filename: 'readme-hero-claro-1280x420.png',
  },
  {
    path: 'brand/assets/logo/06-web-e-redes/readme-hero-escuro-1280x420.png',
    width: 1280,
    height: 420,
    filename: 'readme-hero-escuro-1280x420.png',
  },
  {
    path: 'brand/assets/logo/06-web-e-redes/readme-mexeriquinhas-showcase-1280x360.png',
    width: 1280,
    height: 360,
    filename: 'readme-mexeriquinhas-showcase-1280x360.png',
  },
]

const BRAND_LEDGER_EXCLUDED = new Set([
  'brand/assets/instalador/atualizacao.nsh',
  'brand/assets/logo/05-icone-app/macos/AppIcon.icon/icon.json',
])

const RULE_B_PATHS = [
  'brand/assets/logo/',
  'brand/assets/instalador/',
  'brand/assets/login/',
  'brand/assets/figurinhas/',
  'apps/ios/nuphos-ios/Assets.xcassets/',
]

const UPSTREAM_AUTO_WORKFLOWS = [
  'ci.yml',
  'ci-cache.yml',
  'desktop-deps-cache.yml',
  'openab-cache.yml',
  'ios-ui.yml',
  'runtime-release.yml',
  'release-failure-alert.yml',
]

const APACHE_PACKAGE_MANIFESTS = [
  { path: 'package.json', name: 'nuphos' },
  { path: 'apps/backend/package.json', name: 'nuphos-backend' },
  { path: 'apps/desktop/package.json', name: 'k8s-gui' },
  { path: 'apps/android/package.json', name: 'nuphos-android' },
  { path: 'apps/ios/package.json', name: 'nuphos-ios' },
  { path: 'apps/runtime/package.json', name: 'nuphos-runtime' },
  { path: 'packages/design-tokens/package.json', name: '@nuphos/design-tokens' },
  { path: 'packages/mexeriquinhas/package.json', name: '@mexerica/mexeriquinhas' },
  { path: 'deploy/railway/package.json', name: 'nuphos-railway' },
]

const PRIVATE_REPO_DISCLAIMER_FILES = [
  'apps/runtime/mexerica/README.md',
  'deploy/compose/README.md',
  'deploy/helm/README.md',
  'deploy/railway/README.md',
  'deploy/mexerica/README.md',
  'deploy/mexerica/docker-compose.override.yml',
  'deploy/mexerica/env.exemplo',
]

const PRIVATE_REPO_DISCLAIMER_PATTERNS = [
  /\benquanto\s+o\s+(?:reposit[oó]rio|pacote)\s+for\s+privado\b/giu,
  /\benquanto\s+ele\s+for\s+privado\b/giu,
  /\bdo\s+reposit[oó]rio\s+privado\b/giu,
  /\bwhile\s+(?:the|that|its)\s+(?:repository|package)\s+is\s+private\b/giu,
  /\bis\s+private\s+while\s+(?:its|the)\s+repository\s+is\b/giu,
]

const LINK_CHECK_DOCS = [
  'README.md',
  'CONTRIBUTING.md',
  'TRADEMARK.md',
  'SECURITY.md',
  'SUPPORT.md',
  'CODE_OF_CONDUCT.md',
  'docs/mexerica/open-source-readiness.md',
  'apps/backend/README.md',
  'apps/desktop/README.md',
  'apps/runtime/README.md',
  'apps/runtime/mexerica/README.md',
  'apps/android/README.md',
  'apps/android/RELEASE.md',
  'deploy/compose/README.md',
  'deploy/helm/README.md',
  'deploy/railway/README.md',
  'deploy/mexerica/README.md',
  'packages/design-tokens/README.md',
  'docs/releases.md',
]

const SECRET_SCAN_DOCS = [
  'README.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'TRADEMARK.md',
  'CODE_OF_CONDUCT.md',
  'SUPPORT.md',
  'LICENSE',
  'NOTICE',
  '.github/CODEOWNERS',
  '.github/ISSUE_TEMPLATE/config.yml',
  '.github/pull_request_template.md',
  '.github/dependabot.yml',
  'apps/backend/README.md',
  'apps/desktop/README.md',
  'apps/runtime/README.md',
  'apps/android/README.md',
  'apps/runtime/mexerica/README.md',
  'deploy/compose/README.md',
  'deploy/helm/README.md',
  'deploy/railway/README.md',
  'deploy/mexerica/README.md',
  'deploy/mexerica/docker-compose.override.yml',
  'deploy/mexerica/env.exemplo',
  'packages/design-tokens/README.md',
  'docs/releases.md',
  'docs/mexerica/open-source-readiness.md',
]

const REPO_GATE_RE =
  /(?:github\.repository\s*==\s*['"]nuphos\/nuphos['"]|['"]nuphos\/nuphos['"]\s*==\s*github\.repository)/iu
const README_RAW_NUPHOS_URL_BAN_RE =
  /nuphos\.ai|assets\/nuphos-banner\.jpg|github\.com\/nuphos\/nuphos|ghcr\.io\/nuphos\/|s3:\/\/nuphos-/iu
const MANUAL_ONLY_WORKFLOW_TRIGGERS = new Set(['workflow_dispatch', 'workflow_call'])
const SHA_PINNED_ACTION_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[^@\s]+)?@[0-9a-f]{40}$/u
const DOCKER_PINNED_ACTION_RE = /^docker:\/\/\S+@sha256:[0-9a-f]{64}$/u

const SECRET_RULES = [
  { kind: 'github-pat', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/gu },
  { kind: 'github-fine-pat', re: /\bgithub_pat_\w{22,}\b/gu },
  { kind: 'aws-access-key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/gu },
  { kind: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/gu },
  { kind: 'slack-token', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/gu },
  {
    kind: 'openai-anthropic-key',
    re: /\bsk-(?:proj-|live-|test-|ant-api\d{2}-)[A-Za-z0-9_-]{20,}\b/gu,
  },
  { kind: 'legacy-sk-key', re: /\bsk-[A-Za-z0-9]{40,}\b/gu },
  { kind: 'private-key-pem', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/gu },
  { kind: 'stripe-live-key', re: /\b(?:sk|rk)_live_[0-9A-Za-z]{24,}\b/gu },
  { kind: 'resend-key', re: /\bre_\w{24,}\b/gu },
  { kind: 'sendgrid-key', re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/gu },
  { kind: 'npm-token', re: /\bnpm_[A-Za-z0-9]{36}\b/gu },
  { kind: 'pypi-token', re: /\bpypi-AgEI[A-Za-z0-9_-]{50,}\b/gu },
]

const SECRET_ALLOWLIST_RE =
  /Fictional|ForCiOnly|Example|Placeholder|Dummy|AKIAIOSFODNN7EXAMPLE|0{10,}/iu

const LAUNCH_RUNBOOK_PATH = 'docs/mexerica/open-source-readiness.md'

const OSS_PROGRAM_KEYWORDS = [
  { label: 'GitHub Actions', re: /\bGitHub\s+Actions\b/iu },
  { label: 'CodeQL', re: /\bCodeQL\b/iu },
  { label: 'Dependabot', re: /\bDependabot\b/iu },
  { label: '1Password', re: /\b1Password\b/iu },
  { label: 'Sentry', re: /\bSentry\b/iu },
  { label: 'Cloudflare', re: /\bCloudflare\b/iu },
  { label: 'Linear', re: /\bLinear\b/iu },
  { label: 'PostHog', re: /\bPostHog\b/iu },
  { label: 'Datadog', re: /\bDatadog\b/iu },
  { label: 'GitHub Sponsors', re: /\bGitHub\s+Sponsors\b/iu },
  { label: 'JetBrains', re: /\bJetBrains\b/iu },
  { label: 'Vercel', re: /\bVercel\b/iu },
  { label: 'Netlify', re: /\bNetlify\b/iu },
  { label: 'Algolia', re: /\bAlgolia\b/iu },
  { label: 'Open Source Program', re: /\bOpen\s+Source\s+Program\b/iu },
  { label: 'GHCR', re: /\bGHCR\b/iu },
  {
    label: 'GitHub Free / Public',
    re: /\b(?:GitHub\s+Free|unlimited\s+minutes|minutos\s+ilimitados)\b/iu,
  },
]

function absPath(relPath) {
  return resolve(ROOT_DIR, relPath)
}

function fileExists(relPath) {
  return existsSync(absPath(relPath))
}

function readText(relPath) {
  return readFileSync(absPath(relPath), 'utf8')
}

function readBytes(relPath) {
  return readFileSync(absPath(relPath))
}

function readJson(relPath) {
  return JSON.parse(readText(relPath))
}

function normalizeLf(text) {
  return text.replaceAll('\r\n', '\n')
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function formatSample(items, limit = 15) {
  if (items.length <= limit) {
    return items.join('\n')
  }

  return `${items.slice(0, limit).join('\n')}\n... and ${items.length - limit} more`
}

function walkFiles(relDir) {
  const start = absPath(relDir)

  if (!existsSync(start)) {
    return []
  }

  const out = []
  const stack = [start]

  while (stack.length > 0) {
    const dir = stack.pop()
    const entries = readdirSync(dir, { withFileTypes: true })

    for (const entry of entries) {
      const full = join(dir, entry.name)

      if (entry.isDirectory()) {
        stack.push(full)
      } else if (entry.isFile()) {
        out.push(relative(ROOT_DIR, full).split('\\').join('/'))
      }
    }
  }

  out.sort()

  return out
}

function gitLsFiles() {
  const raw = execFileSync('git', ['-C', ROOT_DIR, 'ls-files', '-z'], { encoding: 'utf8' })

  return raw.split('\0').filter(Boolean)
}

function stripHtmlComments(text) {
  let out = ''
  let cursor = 0

  while (cursor < text.length) {
    const open = text.indexOf('<!--', cursor)

    if (open === -1) {
      out += text.slice(cursor)
      break
    }

    out += text.slice(cursor, open)
    const close = text.indexOf('-->', open + 4)

    if (close === -1) {
      out += text.slice(open).replaceAll(/[^\n]/gu, '')
      break
    }

    const inner = text.slice(open, close + 3)

    out += inner.replaceAll(/[^\n]/gu, '')
    cursor = close + 3
  }

  return out
}

function stripJsComments(src) {
  let out = ''
  let i = 0
  let quote = ''

  while (i < src.length) {
    const ch = src[i]
    const next = src[i + 1] ?? ''

    if (quote) {
      out += ch
      if (ch === '\\' && i + 1 < src.length) {
        out += next
        i += 2
        continue
      }

      if (ch === quote) {
        quote = ''
      }

      i += 1
      continue
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      out += ch
      i += 1
      continue
    }

    if (ch === '/' && next === '/') {
      const nl = src.indexOf('\n', i + 2)

      if (nl === -1) {
        break
      }

      out += '\n'
      i = nl + 1
      continue
    }

    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2)

      if (end === -1) {
        break
      }

      out += src.slice(i, end + 2).replaceAll(/[^\n]/gu, '')
      i = end + 2
      continue
    }

    out += ch
    i += 1
  }

  return out
}

function extractApacheSections(text) {
  const lf = normalizeLf(text)
  const startIdx = lf.indexOf(APACHE_TERMS_START)
  const endIdx = lf.indexOf(APACHE_TERMS_END)

  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    return null
  }

  const endAfter = endIdx + APACHE_TERMS_END.length

  return {
    header: lf.slice(0, startIdx),
    body: lf.slice(startIdx, endAfter),
    appendix: lf.slice(endAfter),
  }
}

function extractCanonicalSection6(licenseText) {
  const lf = normalizeLf(licenseText)
  const startIdx = lf.indexOf('6. Trademarks.')
  const endIdx = lf.indexOf('7. Disclaimer of Warranty.')

  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return ''
  }

  const raw = lf.slice(startIdx + '6. Trademarks.'.length, endIdx)

  return raw.replaceAll(/\s+/gu, ' ').trim()
}

function extractMarkdownBlockquotes(md) {
  const lines = normalizeLf(md).split('\n')
  const blocks = []
  let current = []

  for (const line of lines) {
    if (/^\s*>/u.test(line)) {
      current.push(line.replace(/^\s*>\s?/u, ''))
    } else if (current.length > 0) {
      blocks.push(current.join(' ').replaceAll(/\s+/gu, ' ').trim())
      current = []
    }
  }

  if (current.length > 0) {
    blocks.push(current.join(' ').replaceAll(/\s+/gu, ' ').trim())
  }

  return blocks
}

function hasSection4bHeader(relPath, maxLines = 15) {
  const lines = normalizeLf(readText(relPath)).split('\n').slice(0, maxLines)

  return lines.join('\n').includes(SECTION_4B_MARKER)
}

function parseNoticeTopListedFiles(noticeText) {
  const lf = normalizeLf(noticeText)
  const parts = lf.split(NOTICE_SEPARATOR)
  const top = parts[0] ?? ''
  const found = new Set()

  for (const rawLine of top.split('\n')) {
    const candidate = rawLine.trim().replace(/^-\s+/u, '')

    if (!candidate || candidate.includes(' ') || candidate.startsWith('#')) {
      continue
    }

    if (fileExists(candidate) && statSync(absPath(candidate)).isFile()) {
      found.add(candidate)
    }
  }

  return [...found].sort()
}

function stripValidatedXmlComments(src, errors, relPath) {
  let out = ''
  let cursor = 0

  while (cursor < src.length) {
    const open = src.indexOf('<!--', cursor)

    if (open === -1) {
      out += src.slice(cursor)
      break
    }

    out += src.slice(cursor, open)
    const close = src.indexOf('-->', open + 4)

    if (close === -1) {
      errors.push(`${relPath}: unclosed XML comment starting at offset ${open}`)
      break
    }

    const inner = src.slice(open + 4, close)

    if (inner.includes('--')) {
      errors.push(`${relPath}: illegal "--" inside XML comment`)
    }

    cursor = close + 3
  }

  return out
}

function stripXmlCdata(src, errors, relPath) {
  let out = ''
  let cursor = 0

  while (cursor < src.length) {
    const open = src.indexOf('<![CDATA[', cursor)

    if (open === -1) {
      out += src.slice(cursor)
      break
    }

    out += src.slice(cursor, open)
    const close = src.indexOf(']]>', open + 9)

    if (close === -1) {
      errors.push(`${relPath}: unclosed CDATA section`)
      break
    }

    cursor = close + 3
  }

  return out
}

function findTagEndOutsideQuotes(src, openIdx) {
  let quote = ''

  for (let i = openIdx + 1; i < src.length; i += 1) {
    const ch = src[i]

    if (quote) {
      if (ch === quote) {
        quote = ''
      }

      continue
    }

    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }

    if (ch === '<') {
      return -2
    }

    if (ch === '>') {
      return i
    }
  }

  return -1
}

function validateXmlWellFormed(relPath, rawSrc, expectedRoot = '') {
  const errors = []
  let src = normalizeLf(rawSrc)

  if (src.startsWith('\uFEFF')) {
    src = src.slice(1)
  }

  if (/<\?xml\b/u.test(src)) {
    if (!src.startsWith('<?xml ')) {
      errors.push(`${relPath}: <?xml prolog must start at byte 0 (found content before <?xml)`)
    } else {
      const prologEnd = src.indexOf('?>')

      if (prologEnd === -1 || src.slice(0, prologEnd).includes('\n')) {
        errors.push(`${relPath}: malformed <?xml ...?> prolog on line 1`)
      } else {
        src = src.slice(prologEnd + 2)
      }
    }
  }

  src = stripValidatedXmlComments(src, errors, relPath)
  src = stripXmlCdata(src, errors, relPath)

  const stack = []
  let rootCount = 0
  let rootName = ''
  let cursor = 0

  while (cursor < src.length) {
    const open = src.indexOf('<', cursor)

    if (open === -1) {
      if (src.slice(cursor).trim().length > 0 && stack.length === 0) {
        errors.push(`${relPath}: unexpected trailing text outside root element`)
      }

      break
    }

    if (stack.length === 0 && src.slice(cursor, open).trim().length > 0) {
      errors.push(`${relPath}: unexpected text outside root element`)
    }

    const close = findTagEndOutsideQuotes(src, open)

    if (close === -2) {
      errors.push(`${relPath}: unescaped "<" inside XML tag at offset ${open}`)
      break
    }

    if (close === -1) {
      errors.push(`${relPath}: unclosed XML tag starting at offset ${open}`)
      break
    }

    const token = src.slice(open + 1, close).trim()

    if (token.startsWith('/')) {
      const closeName = token.slice(1).trim()
      const popped = stack.pop()

      if (popped !== closeName) {
        errors.push(
          `${relPath}: mismatched closing tag </${closeName}> (expected </${popped ?? 'none'}>)`,
        )
      }
    } else if (!token.startsWith('!') && !token.startsWith('?')) {
      const selfClosing = token.endsWith('/')
      const nameMatch = /^([A-Za-z_][\w:.-]*)/u.exec(token)

      if (!nameMatch) {
        errors.push(`${relPath}: invalid XML tag name in <${token.slice(0, 30)}>`)
      } else {
        const tagName = nameMatch[1]

        if (stack.length === 0) {
          rootCount += 1
          rootName = tagName
        }

        if (!selfClosing) {
          stack.push(tagName)
        }
      }
    }

    cursor = close + 1
  }

  if (stack.length > 0) {
    errors.push(`${relPath}: unclosed XML elements at EOF: ${stack.join(', ')}`)
  }

  if (rootCount !== 1) {
    errors.push(`${relPath}: expected exactly 1 root element, found ${rootCount}`)
  }

  if (expectedRoot && rootName && rootName !== expectedRoot) {
    errors.push(`${relPath}: expected root element <${expectedRoot}>, found <${rootName}>`)
  }

  return errors
}

function inspectPng(relPath) {
  const errors = []

  if (!fileExists(relPath)) {
    return {
      exists: false,
      valid: false,
      errors: [`${relPath}: file does not exist`],
    }
  }

  const buf = readBytes(relPath)

  if (buf.length < 33) {
    return {
      exists: true,
      valid: false,
      bytes: buf.length,
      errors: [`${relPath}: file too small (${buf.length} bytes) to be a valid PNG`],
    }
  }

  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) {
    errors.push(`${relPath}: invalid 8-byte PNG signature`)
  }

  const ihdrLen = buf.readUInt32BE(8)
  const ihdrType = buf.subarray(12, 16).toString('ascii')
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  const bitDepth = buf[24]
  const colorType = buf[25]

  if (ihdrLen !== 13) {
    errors.push(`${relPath}: expected IHDR chunk length 13, got ${ihdrLen}`)
  }

  if (ihdrType !== 'IHDR') {
    errors.push(`${relPath}: expected IHDR chunk type, got ${JSON.stringify(ihdrType)}`)
  }

  if (!VALID_PNG_BIT_DEPTHS.has(bitDepth)) {
    errors.push(`${relPath}: invalid PNG bit depth ${bitDepth}`)
  }

  if (!VALID_PNG_COLOR_TYPES.has(colorType)) {
    errors.push(`${relPath}: invalid PNG color type ${colorType}`)
  }

  if (!buf.includes(Buffer.from('IDAT'))) {
    errors.push(`${relPath}: missing IDAT chunk`)
  }

  if (!buf.subarray(buf.length - 8).equals(PNG_IEND_TRAILER)) {
    errors.push(`${relPath}: missing valid IEND trailer`)
  }

  return {
    exists: true,
    valid: errors.length === 0,
    width,
    height,
    bytes: buf.length,
    bitDepth,
    colorType,
    sha256: sha256Hex(buf),
    errors,
  }
}

function parseArteHashesTsv() {
  const lines = normalizeLf(readText('brand/ARTE-HASHES.tsv')).split('\n')
  let headerCols = []
  const rows = []
  const seenPaths = new Set()
  const duplicates = []
  const badColRows = []

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx]

    if (!line.trim() || line.startsWith('#')) {
      continue
    }

    const cols = line.split('\t')

    if (headerCols.length === 0) {
      headerCols = cols
      continue
    }

    const lineNo = idx + 1

    if (cols.length !== 11) {
      badColRows.push(`line ${lineNo}: expected 11 columns, got ${cols.length}`)
      continue
    }

    const rowPath = cols[0]

    if (seenPaths.has(rowPath)) {
      duplicates.push(`line ${lineNo}: duplicate path ${rowPath}`)
    } else {
      seenPaths.add(rowPath)
    }

    rows.push({
      lineNo,
      path: rowPath,
      group: cols[1],
      rule: cols[2],
      sha256: cols[8],
      bytes: Number.parseInt(cols[9], 10),
      rawBytes: cols[9],
      cols,
    })
  }

  return { headerCols, rows, seenPaths, duplicates, badColRows }
}

function advanceYamlQuotedChar(text, idx, quote) {
  const ch = text[idx]

  if (quote === '"') {
    if (ch === '\\' && idx + 1 < text.length) {
      return { nextIdx: idx + 1, quote }
    }

    if (ch === '"') {
      return { nextIdx: idx, quote: '' }
    }

    return { nextIdx: idx, quote }
  }

  if (ch === "'" && text[idx + 1] === "'") {
    return { nextIdx: idx + 1, quote }
  }

  if (ch === "'") {
    return { nextIdx: idx, quote: '' }
  }

  return { nextIdx: idx, quote }
}

function stripYamlLineComment(line) {
  let quote = ''
  let i = 0

  while (i < line.length) {
    const ch = line[i]

    if (quote) {
      const state = advanceYamlQuotedChar(line, i, quote)

      i = state.nextIdx + 1
      quote = state.quote
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
      i += 1
      continue
    }

    if (ch === '#' && (i === 0 || /\s/u.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd()
    }

    i += 1
  }

  return line.trimEnd()
}

function hasNonEmptyNeeds(lines, idx, stripped) {
  const needsVal = stripped.slice('    needs:'.length).trim()

  if (needsVal) {
    return !/^\[\s*\]$/u.test(needsVal)
  }

  let k = idx + 1

  while (k < lines.length && stripYamlLineComment(lines[k]).trim() === '') {
    k += 1
  }

  return k < lines.length && /^ {4,}-\s+\S/u.test(stripYamlLineComment(lines[k]))
}

function collectIndentedIfContinuation(lines, startIdx, stripComments) {
  const parts = []
  let j = startIdx

  while (j < lines.length) {
    const nextRaw = lines[j]

    if (nextRaw.trim() === '') {
      j += 1
      continue
    }

    if (!/^ {5,}/u.test(nextRaw)) {
      break
    }

    const piece = stripComments ? stripYamlLineComment(nextRaw).trim() : nextRaw.trim()

    if (piece) {
      parts.push(piece)
    }

    j += 1
  }

  return { parts, nextIdx: j }
}

function parseWorkflowJobs(yamlText) {
  const lines = normalizeLf(yamlText).split('\n')
  const jobs = []
  let inJobs = false
  let current = null
  let i = 0

  while (i < lines.length) {
    const raw = lines[i]
    const stripped = stripYamlLineComment(raw)

    if (/^[A-Za-z0-9_-]+:/u.test(stripped)) {
      inJobs = /^jobs:\s*$/u.test(stripped)
      current = null
      i += 1
      continue
    }

    if (!inJobs) {
      i += 1
      continue
    }

    const jobMatch = /^ {2}([A-Za-z0-9_-]+):\s*$/u.exec(stripped)

    if (jobMatch) {
      current = {
        id: jobMatch[1],
        lineNo: i + 1,
        hasNeeds: false,
        ifExpr: '',
      }
      jobs.push(current)
      i += 1
      continue
    }

    if (!current) {
      i += 1
      continue
    }

    if (/^ {4}needs:/u.test(stripped)) {
      if (hasNonEmptyNeeds(lines, i, stripped)) {
        current.hasNeeds = true
      }

      i += 1
      continue
    }

    if (!stripped.startsWith('    if:')) {
      i += 1
      continue
    }

    const inlineVal = stripped.slice('    if:'.length).trim()

    if (/^[>|](?:[1-9][-+]?|[-+][1-9]?)?$/u.test(inlineVal)) {
      const { parts, nextIdx } = collectIndentedIfContinuation(lines, i + 1, false)

      current.ifExpr = parts.join(' ')
      i = nextIdx
    } else {
      const { parts, nextIdx } = collectIndentedIfContinuation(lines, i + 1, true)
      const allParts = inlineVal ? [inlineVal, ...parts] : parts

      current.ifExpr = stripOuterYamlDoubleQuotes(allParts.join(' '))
      i = nextIdx
    }
  }

  return jobs
}

function stripOuterYamlDoubleQuotes(rawExpr) {
  const trimmed = rawExpr.trim()

  if (trimmed.length < 2 || !trimmed.startsWith('"') || !trimmed.endsWith('"')) {
    return trimmed
  }

  let escaped = false

  for (let i = 1; i < trimmed.length - 1; i += 1) {
    const ch = trimmed[i]

    if (escaped) {
      escaped = false
      continue
    }

    if (ch === '\\') {
      escaped = true
      continue
    }

    if (ch === '"') {
      return trimmed
    }
  }

  if (escaped) {
    return trimmed
  }

  return trimmed.slice(1, -1).replaceAll('\\"', '"').replaceAll('\\\\', '\\').trim()
}

function advanceQuotedChar(expr, idx, quote) {
  const ch = expr[idx]

  if (ch === "'" && quote === "'" && expr[idx + 1] === "'") {
    return { nextIdx: idx + 1, quote }
  }

  if (ch === quote) {
    return { nextIdx: idx, quote: '' }
  }

  return { nextIdx: idx, quote }
}

function hasBalancedParens(expr) {
  let depth = 0
  let quote = ''
  let i = 0

  while (i < expr.length) {
    const ch = expr[i]

    if (quote) {
      const state = advanceQuotedChar(expr, i, quote)

      i = state.nextIdx + 1
      quote = state.quote
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
    } else if (ch === '(') {
      depth += 1
    } else if (ch === ')') {
      depth -= 1

      if (depth < 0) {
        return false
      }
    }

    i += 1
  }

  return depth === 0 && quote === ''
}

function isWrappedInOuterParens(expr) {
  if (!expr.startsWith('(') || !expr.endsWith(')')) {
    return false
  }

  let depth = 0
  let quote = ''
  let i = 0

  while (i < expr.length) {
    const ch = expr[i]

    if (quote) {
      const state = advanceQuotedChar(expr, i, quote)

      i = state.nextIdx + 1
      quote = state.quote
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
    } else if (ch === '(') {
      depth += 1
    } else if (ch === ')') {
      depth -= 1

      if (depth === 0 && i < expr.length - 1) {
        return false
      }
    }

    i += 1
  }

  return depth === 0
}

function unwrapExpressionParens(rawExpr) {
  let expr = rawExpr.trim()

  while (isWrappedInOuterParens(expr)) {
    expr = expr.slice(1, -1).trim()
  }

  return expr
}

function containsExpressionDelimitersOutsideQuotes(expr) {
  let quote = ''
  let i = 0

  while (i < expr.length) {
    const ch = expr[i]

    if (quote) {
      const state = advanceQuotedChar(expr, i, quote)

      i = state.nextIdx + 1
      quote = state.quote
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
      i += 1
      continue
    }

    if (expr.startsWith('${{', i) || expr.startsWith('}}', i)) {
      return true
    }

    i += 1
  }

  return false
}

function splitTopLevelLogical(expr, op) {
  const parts = []
  let start = 0
  let depth = 0
  let quote = ''
  let i = 0

  while (i < expr.length) {
    const ch = expr[i]

    if (quote) {
      const state = advanceQuotedChar(expr, i, quote)

      i = state.nextIdx + 1
      quote = state.quote
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
    } else if (ch === '(') {
      depth += 1
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1)
    } else if (depth === 0 && ch === op[0] && expr[i + 1] === op[1]) {
      parts.push(expr.slice(start, i).trim())
      start = i + 2
      i += 2
      continue
    }

    i += 1
  }

  parts.push(expr.slice(start).trim())

  return parts
}

function splitTopLevelOrBranches(rawExpr) {
  return splitTopLevelLogical(unwrapExpressionParens(rawExpr), '||')
}

function isExactRepoGateAtom(expr) {
  return /^(?:github\.repository\s*==\s*['"]nuphos\/nuphos['"]|['"]nuphos\/nuphos['"]\s*==\s*github\.repository)$/iu.test(
    expr,
  )
}

function isSafelyRepoGatedBranch(rawExpr) {
  const expr = unwrapExpressionParens(rawExpr)

  if (!expr || !hasBalancedParens(expr)) {
    return false
  }

  const orBranches = splitTopLevelOrBranches(expr)

  if (orBranches.length > 1) {
    return orBranches.every((branch) => isSafelyRepoGatedBranch(branch))
  }

  const andTerms = splitTopLevelLogical(expr, '&&')

  if (andTerms.length > 1) {
    return andTerms.some((term) => isSafelyRepoGatedBranch(term))
  }

  return isExactRepoGateAtom(expr)
}

function isSafelyRepoGated(ifExpr) {
  if (!ifExpr || !REPO_GATE_RE.test(ifExpr)) {
    return false
  }

  let expr = ifExpr.trim()

  if (expr.startsWith('${{') && expr.endsWith('}}')) {
    expr = expr.slice(3, -2).trim()
  }

  if (!expr || containsExpressionDelimitersOutsideQuotes(expr)) {
    return false
  }

  return isSafelyRepoGatedBranch(expr)
}

function jobRequiresRepoGate(job) {
  if (!job.hasNeeds) {
    return true
  }

  return /\b(?:always|cancelled|failure|success)\s*\(/iu.test(job.ifExpr)
}

function stripSurroundingQuotes(token) {
  return token.trim().replace(/^['"]|['"]$/gu, '')
}

function findNextIndentedUsesValue(lines, startIdx, keyIndent) {
  for (let j = startIdx; j < lines.length; j += 1) {
    const nextCleaned = stripYamlLineComment(lines[j])

    if (nextCleaned.trim() === '') {
      continue
    }

    const nextIndent = nextCleaned.length - nextCleaned.trimStart().length

    if (nextIndent <= keyIndent) {
      return null
    }

    const nextVal = stripSurroundingQuotes(nextCleaned)

    return nextVal ? { lineNo: j + 1, value: nextVal } : null
  }

  return null
}

function extractUsesEntriesFromText(yamlText, relPath) {
  const lines = normalizeLf(yamlText).split('\n')
  const entries = []

  for (let i = 0; i < lines.length; i += 1) {
    const cleaned = stripYamlLineComment(lines[i])
    const match = /^(\s*(?:-\s+)?)uses:(.*)$/u.exec(cleaned)

    if (!match) {
      continue
    }

    const keyIndent = match[1].length
    const inlineValue = stripSurroundingQuotes(match[2])

    if (inlineValue) {
      entries.push({ file: relPath, lineNo: i + 1, value: inlineValue })
      continue
    }

    const nextEntry = findNextIndentedUsesValue(lines, i + 1, keyIndent)

    if (nextEntry) {
      entries.push({ file: relPath, lineNo: nextEntry.lineNo, value: nextEntry.value })
    }
  }

  return entries
}

function extractUsesEntries(relPath) {
  return extractUsesEntriesFromText(readText(relPath), relPath)
}

function collectYamlFlowCollection(firstLineRest, lines, nextLineIdx) {
  let braceDepth = 0
  let bracketDepth = 0
  let quote = ''
  let started = false
  const chunks = []
  let lineIdx = nextLineIdx - 1

  while (lineIdx < lines.length) {
    const rawLine = lineIdx === nextLineIdx - 1 ? firstLineRest : lines[lineIdx]
    let out = ''
    let i = 0

    while (i < rawLine.length) {
      const ch = rawLine[i]

      if (quote) {
        const state = advanceYamlQuotedChar(rawLine, i, quote)

        out += rawLine.slice(i, state.nextIdx + 1)
        i = state.nextIdx + 1
        quote = state.quote
        continue
      }

      if (ch === '#' && (i === 0 || /\s/u.test(rawLine[i - 1]))) {
        break
      }

      out += ch

      if (ch === "'" || ch === '"') {
        quote = ch
      } else if (ch === '{') {
        braceDepth += 1
        started = true
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1)
      } else if (ch === '[') {
        bracketDepth += 1
        started = true
      } else if (ch === ']') {
        bracketDepth = Math.max(0, bracketDepth - 1)
      }

      i += 1

      if (started && braceDepth === 0 && bracketDepth === 0) {
        chunks.push(out.trim())

        return chunks.join(' ')
      }
    }

    const trimmed = out.trim()

    if (trimmed) {
      chunks.push(trimmed)
    }

    lineIdx += 1
  }

  return chunks.join(' ')
}

function hasAutoEventInFlowList(flowText) {
  const closeIdx = flowText.lastIndexOf(']')
  const inner = closeIdx === -1 ? flowText.slice(1) : flowText.slice(1, closeIdx)

  for (const part of inner.split(',')) {
    const event = stripSurroundingQuotes(part)

    if (event && !MANUAL_ONLY_WORKFLOW_TRIGGERS.has(event)) {
      return true
    }
  }

  return false
}

function extractFlowMappingEntryKey(rawEntry) {
  let entry = rawEntry.trim()

  if (entry.startsWith('?') && (entry.length === 1 || /\s/u.test(entry[1]))) {
    entry = entry.slice(1).trim()
  }

  if (!entry) {
    return ''
  }

  if (entry[0] === "'" || entry[0] === '"') {
    const quote = entry[0]
    let i = 1

    while (i < entry.length) {
      const state = advanceYamlQuotedChar(entry, i, quote)

      if (state.quote === '') {
        const inner = entry.slice(1, i)

        return quote === "'"
          ? inner.replaceAll("''", "'").trim()
          : inner.replaceAll('\\"', '"').replaceAll('\\\\', '\\').trim()
      }

      i = state.nextIdx + 1
    }

    return entry.slice(1).trim()
  }

  const colonIdx = entry.indexOf(':')

  return (colonIdx === -1 ? entry : entry.slice(0, colonIdx)).trim()
}

function extractTopLevelFlowMappingEntries(flowText) {
  const entries = []
  let braceDepth = 0
  let bracketDepth = 0
  let quote = ''
  let entryStart = -1
  let i = 0

  while (i < flowText.length) {
    const ch = flowText[i]

    if (quote) {
      const state = advanceYamlQuotedChar(flowText, i, quote)

      i = state.nextIdx + 1
      quote = state.quote
      continue
    }

    if (ch === "'" || ch === '"') {
      quote = ch
    } else if (ch === '{') {
      braceDepth += 1

      if (braceDepth === 1 && bracketDepth === 0 && entryStart === -1) {
        entryStart = i + 1
      }
    } else if (ch === '}') {
      if (braceDepth === 1 && bracketDepth === 0 && entryStart !== -1) {
        entries.push(flowText.slice(entryStart, i))
        entryStart = -1
        break
      }

      braceDepth = Math.max(0, braceDepth - 1)
    } else if (ch === '[') {
      bracketDepth += 1
    } else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1)
    } else if (ch === ',' && braceDepth === 1 && bracketDepth === 0 && entryStart !== -1) {
      entries.push(flowText.slice(entryStart, i))
      entryStart = i + 1
    }

    i += 1
  }

  if (entryStart !== -1) {
    entries.push(flowText.slice(entryStart))
  }

  return entries
}

function hasAutoEventInFlowMapping(flowText) {
  for (const rawEntry of extractTopLevelFlowMappingEntries(flowText)) {
    const key = extractFlowMappingEntryKey(rawEntry)

    if (key && !MANUAL_ONLY_WORKFLOW_TRIGGERS.has(key)) {
      return true
    }
  }

  return false
}

function hasAutoEventInBlockOn(lines, startIdx) {
  let blockIndent = null

  for (let j = startIdx; j < lines.length; j += 1) {
    const cleaned = stripYamlLineComment(lines[j])

    if (cleaned.trim() === '') {
      continue
    }

    const indent = cleaned.length - cleaned.trimStart().length

    if (indent === 0) {
      break
    }

    blockIndent ??= indent

    if (indent !== blockIndent) {
      continue
    }

    const trimmed = cleaned.trim()

    if (trimmed.startsWith('{')) {
      return hasAutoEventInFlowMapping(
        collectYamlFlowCollection(lines[j].trimStart(), lines, j + 1),
      )
    }

    if (trimmed.startsWith('[')) {
      return hasAutoEventInFlowList(collectYamlFlowCollection(lines[j].trimStart(), lines, j + 1))
    }

    if (/^-\s/u.test(trimmed)) {
      const event = stripSurroundingQuotes(trimmed.slice(1))

      if (event && !MANUAL_ONLY_WORKFLOW_TRIGGERS.has(event)) {
        return true
      }

      continue
    }

    const keyMatch = /^['"]?([A-Za-z0-9_-]+)['"]?\s*:/u.exec(trimmed)

    if (keyMatch && !MANUAL_ONLY_WORKFLOW_TRIGGERS.has(keyMatch[1])) {
      return true
    }
  }

  return false
}

function hasAutoWorkflowTrigger(yamlText) {
  const lines = normalizeLf(yamlText).split('\n')

  for (let i = 0; i < lines.length; i += 1) {
    const cleaned = stripYamlLineComment(lines[i])
    const onMatch = /^(?:on|'on'|"on"):/u.exec(cleaned)

    if (!onMatch) {
      continue
    }

    const rest = cleaned.slice(onMatch[0].length).trim()
    const rawRest = lines[i].slice(onMatch[0].length).trimStart()

    if (!rest) {
      return hasAutoEventInBlockOn(lines, i + 1)
    }

    if (rest.startsWith('[')) {
      return hasAutoEventInFlowList(collectYamlFlowCollection(rawRest, lines, i + 1))
    }

    if (rest.startsWith('{')) {
      return hasAutoEventInFlowMapping(collectYamlFlowCollection(rawRest, lines, i + 1))
    }

    const event = stripSurroundingQuotes(rest)

    return Boolean(event) && !MANUAL_ONLY_WORKFLOW_TRIGGERS.has(event)
  }

  return false
}

function collectActionYamlFiles() {
  const workflows = walkFiles('.github/workflows').filter((p) => /\.ya?ml$/u.test(p))
  const actions = walkFiles('.github/actions').filter((p) => /\/action\.ya?ml$/u.test(p))

  return [...workflows, ...actions]
}

function extractWebhookStepsFromText(yamlText, relPath) {
  const lines = normalizeLf(yamlText).split('\n')
  const steps = []
  let stepsIndent = -1
  let current = null

  const flushCurrent = () => {
    if (current) {
      steps.push(current)
      current = null
    }
  }

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const trimmedStart = raw.trimStart()
    const indent = raw.length - trimmedStart.length
    const cleaned = stripYamlLineComment(raw)

    if (/^(\s*)steps:\s*$/u.test(cleaned)) {
      flushCurrent()
      stepsIndent = indent
      continue
    }

    if (stepsIndent === -1) {
      continue
    }

    if (trimmedStart === '' || trimmedStart.startsWith('#')) {
      if (current) {
        current.lines.push(raw)
      }

      continue
    }

    const isStepStart =
      (indent === stepsIndent || indent === stepsIndent + 2) && /^-\s+/u.test(trimmedStart)

    if (isStepStart) {
      flushCurrent()
      current = { lineNo: i + 1, dashIndent: indent, lines: [raw] }
      continue
    }

    if (indent <= stepsIndent) {
      flushCurrent()
      stepsIndent = -1
      continue
    }

    if (current) {
      if (indent <= current.dashIndent) {
        flushCurrent()
      } else {
        current.lines.push(raw)
      }
    }
  }

  flushCurrent()

  const webhookSteps = []

  for (const step of steps) {
    const text = step.lines.join('\n')

    if (/\bWEBHOOK\b/u.test(text)) {
      webhookSteps.push({ file: relPath, lineNo: step.lineNo, text })
    }
  }

  return webhookSteps
}

function extractWebhookSteps(relPath) {
  return extractWebhookStepsFromText(readText(relPath), relPath)
}

function hasWebhookEmptyGuard(stepText) {
  const lines = normalizeLf(stepText).split('\n')
  let stepDashIndent = -1
  let inRunBlock = false
  let runKeyIndent = -1

  for (const raw of lines) {
    const trimmedStart = raw.trimStart()
    const indent = raw.length - trimmedStart.length

    if (stepDashIndent === -1 && trimmedStart.startsWith('- ')) {
      stepDashIndent = indent
    }

    if (trimmedStart === '' || trimmedStart.startsWith('#')) {
      continue
    }

    if (inRunBlock && indent <= runKeyIndent) {
      inRunBlock = false
    }

    const withoutDash =
      indent === stepDashIndent && trimmedStart.startsWith('- ')
        ? trimmedStart.slice(2).trimStart()
        : trimmedStart
    const isStepKeyLevel =
      !inRunBlock && (indent === stepDashIndent || indent === stepDashIndent + 2)

    if (isStepKeyLevel && /^if:/u.test(withoutDash)) {
      if (stripYamlLineComment(withoutDash).includes('WEBHOOK')) {
        return true
      }

      continue
    }

    if (isStepKeyLevel && /^run:\s*[>|]/u.test(withoutDash)) {
      inRunBlock = true
      runKeyIndent = indent
      continue
    }

    const codeLine = stripYamlLineComment(trimmedStart)

    if (
      /\[\s*-[nz]\s+["']?\$\{?WEBHOOK/u.test(codeLine) ||
      /\btest\s+-[nz]\s+["']?\$\{?WEBHOOK/u.test(codeLine)
    ) {
      return true
    }
  }

  return false
}

function isForbiddenTrackedEnvFile(relPath) {
  if (!/(?:^|\/)\.env(?:\.[^/]+)?$/u.test(relPath)) {
    return false
  }

  return !/\.(?:example|sample|template)$/iu.test(relPath)
}

function parseDependabotEntries(yamlText) {
  const lines = normalizeLf(yamlText).split('\n')
  const entries = []
  let current = null
  let inDirs = false

  for (const raw of lines) {
    const line = stripYamlLineComment(raw)

    if (!line.trim()) {
      continue
    }

    const ecoMatch = /^ {2}-\s+package-ecosystem:\s*['"]?([^'"\s]+)['"]?/u.exec(line)

    if (ecoMatch) {
      current = { ecosystem: ecoMatch[1], directories: [] }
      entries.push(current)
      inDirs = false
      continue
    }

    if (!current) {
      continue
    }

    const singleDir = /^ {4}directory:\s*['"]?([^'"\s]+)['"]?/u.exec(line)

    if (singleDir) {
      current.directories.push(singleDir[1])
      inDirs = false
      continue
    }

    if (/^ {4}directories:\s*$/u.test(line)) {
      inDirs = true
      continue
    }

    if (inDirs) {
      const itemMatch = /^ {6}-\s*['"]?([^'"\s]+)['"]?/u.exec(line)

      if (itemMatch) {
        current.directories.push(itemMatch[1])
      } else if (/^ {4}[A-Za-z]/u.test(line)) {
        inDirs = false
      }
    }
  }

  return entries
}

function extractSemverCore(rangeStr) {
  const match = /^\^?~?(\d+\.\d+\.\d+)/u.exec(String(rangeStr ?? '').trim())

  return match ? match[1] : ''
}

function stripFencedCodeBlocks(md) {
  const lines = normalizeLf(md).split('\n')
  const out = []
  let fenceChar = ''
  let fenceLen = 0

  for (const line of lines) {
    if (!fenceChar) {
      const open = /^ {0,3}(`{3,}|~{3,})/u.exec(line)

      if (open) {
        fenceChar = open[1][0]
        fenceLen = open[1].length
        out.push('')
      } else {
        out.push(line)
      }
    } else {
      const trimmed = line.trim()
      const isClose =
        trimmed.length >= fenceLen &&
        trimmed[0] === fenceChar &&
        trimmed.replaceAll(fenceChar, '').length === 0

      out.push('')

      if (isClose) {
        fenceChar = ''
        fenceLen = 0
      }
    }
  }

  return out.join('\n')
}

function neutralizeInlineCode(text) {
  let out = ''
  let i = 0

  while (i < text.length) {
    if (text[i] !== '`') {
      out += text[i]
      i += 1
      continue
    }

    let ticks = 0

    while (i + ticks < text.length && text[i + ticks] === '`') {
      ticks += 1
    }

    const delim = '`'.repeat(ticks)
    const close = text.indexOf(delim, i + ticks)

    if (close === -1) {
      out += delim
      i += ticks
      continue
    }

    const inner = text.slice(i + ticks, close)

    out += delim + inner.replaceAll(/[^\n]/gu, ' ') + delim
    i = close + ticks
  }

  return out
}

function stripInlineMdLinksAndTags(rawHeading) {
  let out = ''
  let i = 0

  while (i < rawHeading.length) {
    if (rawHeading[i] === '<') {
      const close = rawHeading.indexOf('>', i + 1)

      if (close !== -1) {
        i = close + 1
        continue
      }
    }

    if (rawHeading[i] === '!' && rawHeading[i + 1] === '[') {
      i += 1
      continue
    }

    if (rawHeading[i] === '[') {
      const closeBracket = rawHeading.indexOf(']', i + 1)

      if (closeBracket !== -1 && rawHeading[closeBracket + 1] === '(') {
        const closeParen = rawHeading.indexOf(')', closeBracket + 2)

        if (closeParen !== -1) {
          out += rawHeading.slice(i + 1, closeBracket)
          i = closeParen + 1
          continue
        }
      }
    }

    out += rawHeading[i]
    i += 1
  }

  return out
}

function slugifyGfmHeading(rawHeading) {
  const cleaned = stripInlineMdLinksAndTags(rawHeading)
    .replaceAll('`', '')
    .replaceAll('**', '')
    .replaceAll('~~', '')
    .replaceAll(/(^|[\s(])__([^_\n]+)__(?=[\s),.:;!?]|$)/gu, '$1$2')
    .replaceAll(/(^|[\s(])_([^_\n]+)_(?=[\s),.:;!?]|$)/gu, '$1$2')
    .trim()
    .toLowerCase()

  return cleaned.replaceAll(/[^\p{L}\p{N}\s_-]/gu, '').replaceAll(' ', '-')
}

function extractHeadingText(line) {
  let i = 0

  while (i < 3 && line[i] === ' ') {
    i += 1
  }

  const hashStart = i

  while (line[i] === '#') {
    i += 1
  }

  const hashCount = i - hashStart

  if (hashCount < 1 || hashCount > 6 || (line[i] !== ' ' && line[i] !== '\t')) {
    return ''
  }

  let heading = line.slice(i + 1).trim()

  while (heading.endsWith('#')) {
    heading = heading.slice(0, -1)
  }

  return heading.trim()
}

const ANCHOR_CACHE = new Map()

function getFileAnchors(relPath) {
  if (ANCHOR_CACHE.has(relPath)) {
    return ANCHOR_CACHE.get(relPath)
  }

  const stripped = stripHtmlComments(stripFencedCodeBlocks(readText(relPath)))
  const anchors = new Set()
  const counts = new Map()

  for (const line of stripped.split('\n')) {
    const headingText = extractHeadingText(line)

    if (headingText) {
      const baseSlug = slugifyGfmHeading(headingText)

      if (baseSlug) {
        const seen = counts.get(baseSlug) ?? 0

        counts.set(baseSlug, seen + 1)
        anchors.add(seen === 0 ? baseSlug : `${baseSlug}-${seen}`)
      }
    }

    for (const idMatch of line.matchAll(/<a\b[^>]*\b(?:id|name)=["']([^"']+)["']/giu)) {
      anchors.add(idMatch[1].toLowerCase())
    }
  }

  ANCHOR_CACHE.set(relPath, anchors)

  return anchors
}

function normalizeLinkDestination(rawDest) {
  const trimmed = rawDest.trim()

  if (trimmed.startsWith('<') && trimmed.endsWith('>')) {
    return trimmed.slice(1, -1).trim()
  }

  return trimmed
}

function parseLinkParenTarget(line, openParenIdx) {
  let cursor = openParenIdx + 1

  while (cursor < line.length && (line[cursor] === ' ' || line[cursor] === '\t')) {
    cursor += 1
  }

  if (cursor >= line.length) {
    return ''
  }

  if (line[cursor] === '<') {
    const endAngle = line.indexOf('>', cursor + 1)

    if (endAngle === -1) {
      return ''
    }

    return line.slice(cursor + 1, endAngle).trim()
  }

  let end = cursor
  let parenDepth = 0

  while (end < line.length) {
    const ch = line[end]

    if (ch === ' ' || ch === '\t') {
      break
    }

    if (ch === '(') {
      parenDepth += 1
    } else if (ch === ')') {
      if (parenDepth === 0) {
        break
      }

      parenDepth -= 1
    }

    end += 1
  }

  return line.slice(cursor, end)
}

function findMatchingBracket(line, openIdx) {
  let depth = 0
  let i = openIdx

  while (i < line.length) {
    if (line[i] === '\\') {
      i += 2
      continue
    }

    if (line[i] === '[') {
      depth += 1
    } else if (line[i] === ']') {
      depth -= 1

      if (depth === 0) {
        return i
      }
    }

    i += 1
  }

  return -1
}

function extractInlineMdLinksFromLine(line, lineNo, targets) {
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] !== '[') {
      continue
    }

    const closeIdx = findMatchingBracket(line, i)

    if (closeIdx === -1 || line[closeIdx + 1] !== '(') {
      continue
    }

    const dest = parseLinkParenTarget(line, closeIdx + 1)

    if (dest) {
      const kind = i > 0 && line[i - 1] === '!' ? 'md-img' : 'md-link'

      targets.push({ lineNo, kind, target: normalizeLinkDestination(dest) })
    }
  }
}

function extractMarkdownTargets(relPath) {
  const cleaned = neutralizeInlineCode(stripHtmlComments(stripFencedCodeBlocks(readText(relPath))))
  const lines = cleaned.split('\n')
  const targets = []

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx]
    const lineNo = idx + 1

    const refDef = /^ {0,3}\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s|$)/u.exec(line)

    if (refDef && !refDef[1].startsWith('^')) {
      targets.push({ lineNo, kind: 'ref-def', target: normalizeLinkDestination(refDef[2]) })
    }

    extractInlineMdLinksFromLine(line, lineNo, targets)
  }

  for (const match of cleaned.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/giu)) {
    const lineNo = cleaned.slice(0, match.index).split('\n').length

    targets.push({ lineNo, kind: 'html-img', target: match[1].trim() })
  }

  for (const match of cleaned.matchAll(/<source\b[^>]*\bsrcset=["']([^"']+)["']/giu)) {
    const lineNo = cleaned.slice(0, match.index).split('\n').length

    for (const candidate of match[1].split(',')) {
      const firstToken = candidate.trim().split(/\s+/u)[0]

      if (firstToken) {
        targets.push({ lineNo, kind: 'html-srcset', target: firstToken })
      }
    }
  }

  for (const match of cleaned.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/giu)) {
    const lineNo = cleaned.slice(0, match.index).split('\n').length

    targets.push({ lineNo, kind: 'html-a', target: match[1].trim() })
  }

  return targets
}

function isValidEmailAddress(raw) {
  const trimmed = raw.trim()

  if (/\s/u.test(trimmed)) {
    return false
  }

  const atIdx = trimmed.indexOf('@')

  if (atIdx <= 0 || atIdx !== trimmed.lastIndexOf('@')) {
    return false
  }

  const domain = trimmed.slice(atIdx + 1)
  const dotIdx = domain.lastIndexOf('.')

  return dotIdx > 0 && dotIdx < domain.length - 1
}

function hasAnyEmailAddress(text) {
  const trailingPunct = new Set(['.', ',', ';', ':', '!', '?'])
  const tokens = text.split(/[\s<>()[\]"'`]+/u)

  for (const raw of tokens) {
    let candidate = raw.replace(/^mailto:/iu, '')

    while (candidate.length > 0 && trailingPunct.has(candidate.at(-1))) {
      candidate = candidate.slice(0, -1)
    }

    if (candidate.includes('@') && isValidEmailAddress(candidate)) {
      return true
    }
  }

  return false
}

function decodeFragmentSafe(fragment) {
  try {
    return decodeURIComponent(fragment).toLowerCase()
  } catch {
    return fragment.toLowerCase()
  }
}

function validateMarkdownLinks(relPath) {
  const violations = []
  const targets = extractMarkdownTargets(relPath)

  for (const item of targets) {
    const { lineNo, target } = item

    if (!target) {
      continue
    }

    if (/^https?:\/\//iu.test(target)) {
      try {
        const parsed = new URL(target)

        if (!parsed.hostname) {
          violations.push(`${relPath}:${lineNo}: external URL missing hostname: ${target}`)
        }
      } catch {
        violations.push(`${relPath}:${lineNo}: malformed external URL: ${target}`)
      }

      continue
    }

    if (/^mailto:/iu.test(target)) {
      if (!isValidEmailAddress(target.slice('mailto:'.length))) {
        violations.push(`${relPath}:${lineNo}: malformed mailto target: ${target}`)
      }

      continue
    }

    if (target.startsWith('#')) {
      const frag = decodeFragmentSafe(target.slice(1))
      const anchors = getFileAnchors(relPath)

      if (!anchors.has(frag)) {
        violations.push(`${relPath}:${lineNo}: broken internal anchor #${frag}`)
      }

      continue
    }

    const hashIdx = target.indexOf('#')
    const rawPathPart = hashIdx === -1 ? target : target.slice(0, hashIdx)
    const rawFrag = hashIdx === -1 ? '' : target.slice(hashIdx + 1)
    const queryIdx = rawPathPart.indexOf('?')
    const cleanPathPart = queryIdx === -1 ? rawPathPart : rawPathPart.slice(0, queryIdx)
    let decodedPath

    try {
      decodedPath = decodeURIComponent(cleanPathPart)
    } catch {
      violations.push(`${relPath}:${lineNo}: invalid percent-encoding in path: ${cleanPathPart}`)
      continue
    }

    const resolved = decodedPath.startsWith('/')
      ? resolve(ROOT_DIR, decodedPath.replace(/^\/+/u, ''))
      : resolve(dirname(absPath(relPath)), decodedPath)

    if (!existsSync(resolved)) {
      violations.push(`${relPath}:${lineNo}: broken relative link "${target}"`)
      continue
    }

    if (rawFrag && resolved.endsWith('.md') && statSync(resolved).isFile()) {
      const relTarget = relative(ROOT_DIR, resolved).split('\\').join('/')
      const frag = decodeFragmentSafe(rawFrag)
      const targetAnchors = getFileAnchors(relTarget)

      if (!targetAnchors.has(frag)) {
        violations.push(
          `${relPath}:${lineNo}: broken cross-file anchor "${target}" in ${relTarget}`,
        )
      }
    }
  }

  return violations
}

function scanSecretsInText(relPath, text) {
  const findings = []
  const lines = normalizeLf(text).split('\n')

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx]

    for (const rule of SECRET_RULES) {
      for (const match of line.matchAll(rule.re)) {
        const token = match[0]

        if (SECRET_ALLOWLIST_RE.test(token)) {
          continue
        }

        findings.push(`${relPath}:${idx + 1}: [${rule.kind}] ${token.slice(0, 8)}...`)
      }
    }
  }

  return findings
}

const ATTRIBUTION_HEADING_PREFIXES = [
  /^(?:License|Licen[çc]a|Attribution|Atribui[çc][ãa]o)\b/iu,
  /^(?:Credits|Cr[eé]ditos|Origin|Origem)\b/iu,
  /^(?:Trademarks?|Marcas|Acknowledgments?|Third[- ]Party|Upstream)\b/iu,
]

function isLicenseAttributionHeading(line) {
  const title = line.replace(/^##\s+/u, '').replace(/^[^\p{L}\p{N}]+/u, '')

  return ATTRIBUTION_HEADING_PREFIXES.some((re) => re.test(title))
}

function stripLicenseAttributionSection(md) {
  const lines = normalizeLf(md).split('\n')
  const kept = []
  let skipping = false

  for (const line of lines) {
    if (/^##\s+/u.test(line)) {
      skipping = isLicenseAttributionHeading(line)
    }

    kept.push(skipping ? '' : line)
  }

  return kept.join('\n')
}

function stripEnvInlineComment(rawVal) {
  if (rawVal.startsWith('#')) {
    return ''
  }

  for (let idx = 1; idx < rawVal.length; idx += 1) {
    if (rawVal[idx] === '#' && /\s/u.test(rawVal[idx - 1])) {
      return rawVal.slice(0, idx).trimEnd()
    }
  }

  return rawVal
}

function findClosingLinkParen(text, openParenIdx) {
  let depth = 1

  for (let i = openParenIdx + 1; i < text.length; i += 1) {
    const ch = text[i]

    if (ch === '\\') {
      i += 1
      continue
    }

    if (ch === '(') {
      depth += 1
    } else if (ch === ')') {
      depth -= 1

      if (depth === 0) {
        return i
      }
    }
  }

  return -1
}

function neutralizeMarkdownRefLinkDefs(text) {
  return text
    .split('\n')
    .map((line) => {
      const match = /^( {0,3}\[[^\]]+\]:[ \t]*)(<[^>\n]+>|\S+)/u.exec(line)

      if (!match) {
        return line
      }

      const maskedUrl = ' '.repeat(match[2].length)

      return `${match[1]}${maskedUrl}${line.slice(match[0].length)}`
    })
    .join('\n')
}

function neutralizeMarkdownLinkUrls(text) {
  let out = ''
  let i = 0

  while (i < text.length) {
    if (text[i] === ']' && text[i + 1] === '(') {
      const closeIdx = findClosingLinkParen(text, i + 1)

      if (closeIdx !== -1) {
        const inner = text.slice(i + 2, closeIdx)

        out += `](${inner.replaceAll(/[^\n]/gu, ' ')})`
        i = closeIdx + 1
        continue
      }
    }

    out += text[i]
    i += 1
  }

  return neutralizeMarkdownRefLinkDefs(out)
}

function findReadmeNuphosLeakLines(md) {
  const withoutCode = neutralizeInlineCode(stripHtmlComments(stripFencedCodeBlocks(md)))
  const proseOnly = stripLicenseAttributionSection(withoutCode)
  const proseWithoutUrls = neutralizeMarkdownLinkUrls(proseOnly)
  const rawLines = proseOnly.split('\n')
  const urlMaskedLines = proseWithoutUrls.split('\n')
  const leaks = []

  for (let i = 0; i < rawLines.length; i += 1) {
    if (README_RAW_NUPHOS_URL_BAN_RE.test(rawLines[i]) || /\bnuphos\b/iu.test(urlMaskedLines[i])) {
      leaks.push(`line ${i + 1}: ${rawLines[i].trim()}`)
    }
  }

  return leaks
}

function getGitignoreRules() {
  const lines = normalizeLf(readText('.gitignore')).split('\n')
  const rules = new Set()

  for (const raw of lines) {
    const trimmed = raw.trim()

    if (trimmed && !trimmed.startsWith('#')) {
      rules.add(trimmed)
    }
  }

  return rules
}

function hasGitignorePattern(rules, candidates) {
  for (const candidate of candidates) {
    if (rules.has(candidate)) {
      return true
    }
  }

  return false
}

function parseTopLevelYamlValue(yamlText, key) {
  const re = new RegExp(`^${key}:\\s*(.+)$`, 'mu')
  const match = re.exec(normalizeLf(yamlText))

  return match ? match[1].trim().replace(/^['"]|['"]$/gu, '') : ''
}

function collectReadmeImageTargets(readmeText) {
  const cleaned = neutralizeInlineCode(stripHtmlComments(stripFencedCodeBlocks(readmeText)))
  const images = []

  for (const match of cleaned.matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)/gu)) {
    images.push(match[1])
  }

  for (const match of cleaned.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/giu)) {
    images.push(match[1])
  }

  for (const match of cleaned.matchAll(/<source\b[^>]*\bsrcset=["']([^"']+)["']/giu)) {
    for (const candidate of match[1].split(',')) {
      const token = candidate.trim().split(/\s+/u)[0]

      if (token) {
        images.push(token)
      }
    }
  }

  return images
}

function getAllWorkflowFiles() {
  return walkFiles('.github/workflows').filter((p) => /\.ya?ml$/u.test(p))
}

function getAutoTriggeredUpstreamWorkflows() {
  const discovered = new Set(UPSTREAM_AUTO_WORKFLOWS)

  for (const relPath of getAllWorkflowFiles()) {
    const name = basename(relPath)

    if (name.startsWith('mexerica-')) {
      continue
    }

    if (hasAutoWorkflowTrigger(readText(relPath))) {
      discovered.add(name)
    }
  }

  return [...discovered].sort()
}

function checkUpstreamWorkflowGating(workflowName) {
  const relPath = `.github/workflows/${workflowName}`
  const jobs = parseWorkflowJobs(readText(relPath))
  const ungated = []

  if (jobs.length === 0) {
    return [`${relPath}: no jobs parsed under jobs:`]
  }

  for (const job of jobs) {
    if (jobRequiresRepoGate(job) && !isSafelyRepoGated(job.ifExpr)) {
      ungated.push(`${relPath}:${job.lineNo} job "${job.id}" (if: ${job.ifExpr || '<missing>'})`)
    }
  }

  return ungated
}

function extractLicencaLogoCounts(licencaText) {
  const rows = []

  for (const match of licencaText.matchAll(
    /\|\s*`(brand\/assets\/logo\/[^`]*)`\s*\|\s*(\d+)\s*\|/gu,
  )) {
    rows.push({ path: match[1], count: Number.parseInt(match[2], 10) })
  }

  return rows
}

function hasCommercialEntityCaveat(text) {
  const withoutRepoSlug = text.replaceAll(/guilherme-vasques-ltda/giu, '')

  return (
    /\b(?:Ltda|for[- ]profit|comercial|commercial|empresa|CNPJ)\b/iu.test(withoutRepoSlug) ||
    /(?:non[- ]?profit|fins\s+lucrativos|elegibilidade|eligib|sociedade\s+limitada)/iu.test(
      withoutRepoSlug,
    )
  )
}

function checkRunbookTrackBSteps(text) {
  const missing = []
  const checks = [
    {
      step: '1. Full-mirror git history secret scan',
      ok: /(?:gitleaks|trufflehog|git\s+clone\s+--mirror|hist[oó]rico\s+completo|full[- ]mirror|secret\s+scan|varredura\s+de\s+segredos)/iu.test(
        text,
      ),
    },
    {
      step: '2. Stale branch pruning / cleanup',
      ok:
        /(?:branch(?:es)?|ramifica[çc][õo]es)[\s\S]{0,80}(?:prun|delet|remov|apag|limp)/iu.test(
          text,
        ) || /(?:prun|limp|remov)[\s\S]{0,80}(?:branch|ramo)/iu.test(text),
    },
    {
      step: '3. Repo metadata, topics, Discussions, Wiki, web-commit-signoff (gh repo edit)',
      ok:
        /gh\s+repo\s+edit/iu.test(text) &&
        /\b(?:topics?|t[oó]picos?)\b/iu.test(text) &&
        /\b(?:discussions|discuss[õo]es)\b/iu.test(text) &&
        /\bwiki\b/iu.test(text) &&
        /(?:web[- ]commit[- ]signoff|signoff|\bDCO\b)/iu.test(text),
    },
    {
      step: '4. Branch & tag protection rulesets',
      ok:
        /(?:ruleset|branch\s+protection|tag\s+protection)/iu.test(text) ||
        /regras?\s+de\s+(?:branch|prote[çc][ãa]o|tag)/iu.test(text) ||
        /prote[çc][ãa]o\s+de\s+(?:branch|ramo|tag)/iu.test(text),
    },
    {
      step: '5. GitHub Social Preview upload (github-social-preview-1280x640.png)',
      ok:
        /github-social-preview-1280x640\.png/iu.test(text) &&
        /(?:social\s+preview|pr[eé]via\s+social|Settings)/iu.test(text),
    },
    {
      step: '6. Flipping repository visibility to Public',
      ok:
        /(?:visibility[\s=]+public|tornar\s+p[uú]blic|Change\s+repository\s+visibility)/iu.test(
          text,
        ) ||
        /make\s+(?:the\s+)?(?:repo|repository)\s+public/iu.test(text) ||
        /(?:flip[\s\S]{0,40}public|visibilidade[\s\S]{0,80}p[uú]blic|alterar[\s\S]{0,80}p[uú]blic)/iu.test(
          text,
        ),
    },
    {
      step: '7. Private Vulnerability Reporting (immediate post-public step)',
      ok: /(?:private\s+vulnerability\s+reporting|relat[oó]rio\s+privado\s+de\s+vulnerabilidade|security\s+advisories)/iu.test(
        text,
      ),
    },
    {
      step: '8. GHCR container package public visibility (mexerica-runtime)',
      ok:
        /(?:ghcr\.io|mexerica-runtime|packages?)[\s\S]{0,80}(?:p[uú]blic|public|visibilidade|visibility)/iu.test(
          text,
        ) ||
        /(?:p[uú]blic|public)[\s\S]{0,80}(?:ghcr|pacote|package|mexerica-runtime)/iu.test(text),
    },
    {
      step: '9. OSS ecosystem programs / benefits',
      ok: countMatchedOssPrograms(text).length >= 3,
    },
    {
      step: '10. Ltda / commercial-entity eligibility caveats',
      ok: hasCommercialEntityCaveat(text),
    },
  ]

  for (const check of checks) {
    if (!check.ok) {
      missing.push(check.step)
    }
  }

  return missing
}

function countMatchedOssPrograms(text) {
  const matched = []

  for (const item of OSS_PROGRAM_KEYWORDS) {
    if (item.re.test(text)) {
      matched.push(item.label)
    }
  }

  return matched
}

// ============================================================================
// Tier 1 — Feature Coverage (F1–F18)
// ============================================================================

describe('Tier 1 — Feature Coverage', () => {
  it('T1-F1-1: F1 — Root LICENSE matches canonical Apache-2.0 §1–§9 text verbatim', () => {
    assert.ok(fileExists('LICENSE'), '[F1] Root LICENSE file must exist')
    assert.ok(fileExists('apps/runtime/LICENSE'), '[F1] Canonical apps/runtime/LICENSE must exist')

    const rootSections = extractApacheSections(readText('LICENSE'))
    const canonicalSections = extractApacheSections(readText('apps/runtime/LICENSE'))

    assert.ok(rootSections, '[F1] Root LICENSE missing Apache-2.0 TERMS AND CONDITIONS delimiters')
    assert.ok(canonicalSections, '[F1] apps/runtime/LICENSE missing Apache-2.0 delimiters')
    assert.equal(
      rootSections.body,
      canonicalSections.body,
      '[F1] Root LICENSE §1–§9 differs from canonical Apache-2.0 in apps/runtime/LICENSE',
    )
  })

  it('T1-F1-2: F1 — Root LICENSE header and Appendix use standard Apache-2.0 boilerplate', () => {
    const sections = extractApacheSections(readText('LICENSE'))

    assert.ok(sections, '[F1] Root LICENSE missing Apache-2.0 sections')
    assert.match(sections.header, /Apache License/u, '[F1] LICENSE header must name Apache License')
    assert.match(
      sections.header,
      /Version 2\.0, January 2004/u,
      '[F1] LICENSE header must specify Version 2.0, January 2004',
    )
    assert.match(
      sections.header,
      /www\.apache\.org\/licenses\//u,
      '[F1] LICENSE header must reference www.apache.org/licenses/',
    )
    assert.match(
      sections.appendix,
      /APPENDIX: How to apply the Apache License to your work\./u,
      '[F1] LICENSE must include standard Apache-2.0 Appendix heading',
    )
    assert.match(
      sections.appendix,
      /Copyright \[yyyy\] \[name of copyright owner\]/u,
      '[F1] LICENSE Appendix must use standard boilerplate Copyright [yyyy] [name of copyright owner]',
    )
    assert.match(
      sections.appendix,
      /www\.apache\.org\/licenses\/LICENSE-2\.0/u,
      '[F1] LICENSE Appendix must reference www.apache.org/licenses/LICENSE-2.0',
    )
  })

  it('T1-F2-1: F2 — TRADEMARK.md preserves §4(b) header, canonical §6 quote, owner, and repo vs brand clarity', () => {
    assert.ok(fileExists('TRADEMARK.md'), '[F2] TRADEMARK.md must exist')
    assert.ok(
      hasSection4bHeader('TRADEMARK.md', 5),
      '[F2] TRADEMARK.md must preserve the Apache-2.0 §4(b) modification comment at top',
    )

    const raw = readText('TRADEMARK.md')
    const prose = stripHtmlComments(raw)
    const canonicalS6 = extractCanonicalSection6(readText('apps/runtime/LICENSE'))
    const quotes = extractMarkdownBlockquotes(raw)
    const hasExactQuote = quotes.some((q) => q.includes(canonicalS6))

    assert.ok(
      hasExactQuote,
      `[F2] TRADEMARK.md must quote canonical Apache-2.0 §6 verbatim in a blockquote:\nExpected: ${canonicalS6}`,
    )
    assert.match(
      prose,
      /Guilherme Vasques Ltda/u,
      '[F2] TRADEMARK.md body prose (excluding HTML comments) must explicitly name Guilherme Vasques Ltda',
    )
    assert.match(
      prose,
      /mexerica-power/u,
      '[F2] TRADEMARK.md must clarify the mexerica-power repository identifier vs the Mexerica brand',
    )
    assert.match(
      prose,
      /Zeabur Inc\./u,
      '[F2] TRADEMARK.md must retain Zeabur Inc. third-party trademark disclaimer',
    )
  })

  it('T1-F2-2: F2 — TRADEMARK.md covers Rule A and all 5 Rule B brand asset groups', () => {
    const prose = stripHtmlComments(readText('TRADEMARK.md'))

    assert.match(
      prose,
      /brand\/LICENCA-DA-ARTE\.md/u,
      '[F2] TRADEMARK.md must reference brand/LICENCA-DA-ARTE.md',
    )
    assert.match(
      prose,
      /brand\/assets\/mexeriquinhas\//u,
      '[F2] TRADEMARK.md must document Rule A (brand/assets/mexeriquinhas/)',
    )

    const missingRuleB = []

    for (const assetPath of RULE_B_PATHS) {
      if (!prose.includes(assetPath)) {
        missingRuleB.push(assetPath)
      }
    }

    assert.deepEqual(
      missingRuleB,
      [],
      `[F2] TRADEMARK.md is missing Rule B asset paths: ${missingRuleB.join(', ')}`,
    )
  })

  it('T1-F3-1: F3 — CODE_OF_CONDUCT.md exists with Contributor Covenant v2.1 and enforcement contact', () => {
    assert.ok(fileExists('CODE_OF_CONDUCT.md'), '[F3] CODE_OF_CONDUCT.md must exist at repo root')

    const text = readText('CODE_OF_CONDUCT.md')

    assert.match(
      text,
      /Contributor Covenant/iu,
      '[F3] CODE_OF_CONDUCT.md must use Contributor Covenant',
    )
    assert.match(text, /\b2\.1\b/u, '[F3] CODE_OF_CONDUCT.md must be Contributor Covenant v2.1')
    assert.match(text, /##\s+Our Pledge/iu, '[F3] CODE_OF_CONDUCT.md missing "Our Pledge" section')
    assert.match(
      text,
      /##\s+Our Standards/iu,
      '[F3] CODE_OF_CONDUCT.md missing "Our Standards" section',
    )
    assert.match(
      text,
      /##\s+Enforcement/iu,
      '[F3] CODE_OF_CONDUCT.md missing "Enforcement" section',
    )
    assert.match(
      text,
      /##\s+Attribution/iu,
      '[F3] CODE_OF_CONDUCT.md missing "Attribution" section',
    )
    assert.ok(
      hasAnyEmailAddress(text) || text.includes(REPO_SLUG),
      '[F3] CODE_OF_CONDUCT.md must specify a real contact email or repo enforcement channel',
    )
  })

  it('T1-F4-1: F4 — SUPPORT.md exists and routes to Discussions, Issues, Docs, and Private Security', () => {
    assert.ok(fileExists('SUPPORT.md'), '[F4] SUPPORT.md must exist at repo root')

    const text = readText('SUPPORT.md')

    assert.match(
      text,
      /guilherme-vasques-ltda\/mexerica-power\/discussions/iu,
      '[F4] SUPPORT.md must route questions to GitHub Discussions',
    )
    assert.match(
      text,
      /guilherme-vasques-ltda\/mexerica-power\/issues/iu,
      '[F4] SUPPORT.md must route bug reports to GitHub Issues',
    )
    assert.match(
      text,
      /SECURITY\.md/u,
      '[F4] SUPPORT.md must route security reports to SECURITY.md',
    )
    assert.match(
      text,
      /(?:README\.md|openwiki\/)/u,
      '[F4] SUPPORT.md must link to project documentation (README.md or openwiki/)',
    )
  })

  it('T1-F4-2: F4 — .github/CODEOWNERS exists with default owner rule', () => {
    assert.ok(fileExists('.github/CODEOWNERS'), '[F4] .github/CODEOWNERS must exist')

    const lines = normalizeLf(readText('.github/CODEOWNERS')).split('\n')
    const hasDefaultOwner = lines.some((line) => /^\*\s+@[A-Za-z0-9_.-]+/u.test(line.trim()))

    assert.ok(
      hasDefaultOwner,
      '[F4] .github/CODEOWNERS must define a default catch-all rule (e.g. "* @gavasques")',
    )
  })

  it('T1-F5-1: F5 — apps/runtime/NOTICE carries Mexerica derivative notice while preserving Zeabur notice', () => {
    assert.ok(fileExists('apps/runtime/NOTICE'), '[F5] apps/runtime/NOTICE must exist')

    const text = readText('apps/runtime/NOTICE')

    assert.match(text, /Mexerica/u, '[F5] apps/runtime/NOTICE must mention Mexerica')
    assert.match(
      text,
      /Guilherme Vasques Ltda/u,
      '[F5] apps/runtime/NOTICE must credit Guilherme Vasques Ltda',
    )
    assert.match(
      text,
      /Copyright 2026 Zeabur/u,
      '[F5] apps/runtime/NOTICE must preserve Copyright 2026 Zeabur',
    )
    assert.match(text, /\bopenab\b/u, '[F5] apps/runtime/NOTICE must preserve openab attribution')
    assert.match(
      text,
      /THIRD-PARTY SOFTWARE/u,
      '[F5] apps/runtime/NOTICE must preserve THIRD-PARTY SOFTWARE block',
    )
  })

  it('T1-F5-2: F5 — All 30 non-openwiki NOTICE-listed comment-capable files carry Apache-2.0 §4(b) header', () => {
    const missing = []

    for (const relPath of F5_THIRTY_FILES) {
      if (!fileExists(relPath)) {
        missing.push(`${relPath} (missing file)`)
      } else if (!hasSection4bHeader(relPath, 15)) {
        missing.push(`${relPath} (missing "${SECTION_4B_MARKER}" in first 15 lines)`)
      }
    }

    assert.deepEqual(
      missing,
      [],
      `[F5] ${missing.length}/${F5_THIRTY_FILES.length} files missing §4(b) header:\n${formatSample(missing)}`,
    )
  })

  it('T1-F6-1: F6 — Orphaned upstream root assets/ files are deleted', () => {
    const remaining = []

    for (const relPath of F6_DELETED_ROOT_ASSETS) {
      if (fileExists(relPath)) {
        remaining.push(relPath)
      }
    }

    assert.deepEqual(
      remaining,
      [],
      `[F6] Upstream root assets/ files still present on disk:\n${remaining.join('\n')}`,
    )
  })

  it('T1-F7-1: F7 — Bundled upstream Nuphos lockups and app-icons removed from apps/desktop/public/', () => {
    const remaining = []

    for (const relPath of F7_DELETED_DESKTOP_ASSETS) {
      if (fileExists(relPath)) {
        remaining.push(relPath)
      }
    }

    assert.deepEqual(
      remaining,
      [],
      `[F7] Upstream Nuphos assets still present in apps/desktop/public/:\n${formatSample(remaining)}`,
    )
  })

  it('T1-F7-2: F7 — apps/desktop/scripts/render-app-icons.mjs has no active writes to public/app-icons/', () => {
    assert.ok(
      fileExists('apps/desktop/scripts/render-app-icons.mjs'),
      '[F7] apps/desktop/scripts/render-app-icons.mjs should exist',
    )

    const activeCode = stripJsComments(readText('apps/desktop/scripts/render-app-icons.mjs'))

    assert.doesNotMatch(
      activeCode,
      /public\/app-icons|['"]public['"]\s*,\s*['"]app-icons['"]/u,
      '[F7] render-app-icons.mjs still contains active code referencing public/app-icons/',
    )
  })

  it('T1-F8-1: F8 — All 4 Mexerica OSS visual PNG assets exist with exact IHDR dimensions and < 1 MB', () => {
    const failures = []

    for (const spec of F8_VISUAL_CONTRACT) {
      const info = inspectPng(spec.path)

      if (!info.valid) {
        failures.push(...info.errors)
        continue
      }

      if (info.width !== spec.width || info.height !== spec.height) {
        failures.push(
          `${spec.path}: expected ${spec.width}x${spec.height}, got ${info.width}x${info.height}`,
        )
      }

      if (info.bytes >= 1_048_576) {
        failures.push(`${spec.path}: size ${info.bytes} bytes exceeds 1 MB limit (1048576)`)
      }
    }

    assert.deepEqual(failures, [], `[F8] Visual asset contract failures:\n${failures.join('\n')}`)
  })

  it('T1-F8-2: F8 — Visual PNG assets are non-trivial (> 10 KB) with distinct light/dark hero SHA-256', () => {
    const light = inspectPng('brand/assets/logo/06-web-e-redes/readme-hero-claro-1280x420.png')
    const dark = inspectPng('brand/assets/logo/06-web-e-redes/readme-hero-escuro-1280x420.png')

    assert.ok(light.valid, `[F8] Light hero PNG invalid: ${light.errors.join('; ')}`)
    assert.ok(dark.valid, `[F8] Dark hero PNG invalid: ${dark.errors.join('; ')}`)
    assert.notEqual(
      light.sha256,
      dark.sha256,
      '[F8] Light and dark README hero banners must be distinct images (identical SHA-256)',
    )

    const tooSmall = []

    for (const spec of F8_VISUAL_CONTRACT) {
      const info = inspectPng(spec.path)

      if (!info.exists || info.bytes <= 10_240) {
        tooSmall.push(`${spec.path}: ${info.bytes ?? 0} bytes (expected > 10240)`)
      }
    }

    assert.deepEqual(
      tooSmall,
      [],
      `[F8] Visual PNGs appear empty or stubbed (<= 10 KB):\n${tooSmall.join('\n')}`,
    )
  })

  it('T1-F9-1: F9 — brand/ARTE-HASHES.tsv verifies SHA-256 & byte sizes and registers all 4 F8 PNGs as reservada', () => {
    const tsv = parseArteHashesTsv()

    assert.equal(
      tsv.headerCols.length,
      11,
      `[F9] brand/ARTE-HASHES.tsv header must have 11 columns, got ${tsv.headerCols.length}`,
    )
    assert.deepEqual(
      tsv.badColRows,
      [],
      `[F9] Malformed TSV rows:\n${formatSample(tsv.badColRows)}`,
    )

    const mismatches = []
    const rowByPath = new Map()

    for (const row of tsv.rows) {
      rowByPath.set(row.path, row)

      if (!fileExists(row.path)) {
        mismatches.push(`line ${row.lineNo}: missing file on disk: ${row.path}`)
        continue
      }

      const buf = readBytes(row.path)
      const actualSha = sha256Hex(buf)

      if (actualSha !== row.sha256) {
        mismatches.push(
          `line ${row.lineNo}: SHA-256 mismatch for ${row.path} (tsv=${row.sha256}, disk=${actualSha})`,
        )
      }

      if (buf.length !== row.bytes) {
        mismatches.push(
          `line ${row.lineNo}: byte size mismatch for ${row.path} (tsv=${row.rawBytes}, disk=${buf.length})`,
        )
      }
    }

    assert.deepEqual(
      mismatches,
      [],
      `[F9] brand/ARTE-HASHES.tsv hash/size mismatches (${mismatches.length}):\n${formatSample(mismatches)}`,
    )

    const missingF8 = []

    for (const spec of F8_VISUAL_CONTRACT) {
      const entry = rowByPath.get(spec.path)

      if (!entry) {
        missingF8.push(`${spec.path}: not registered in brand/ARTE-HASHES.tsv`)
      } else if (entry.rule !== 'reservada') {
        missingF8.push(`${spec.path}: expected regra_de_uso="reservada", got "${entry.rule}"`)
      }
    }

    assert.deepEqual(
      missingF8,
      [],
      `[F9] F8 visuals missing or misclassified in brand/ARTE-HASHES.tsv:\n${missingF8.join('\n')}`,
    )
  })

  it('T1-F9-2: F9 — brand/LICENCA-DA-ARTE.md counts match logo & TSV counts and LEIA-ME.txt lists all 4 F8 PNGs', () => {
    const tsv = parseArteHashesTsv()
    const licencaText = readText('brand/LICENCA-DA-ARTE.md')
    const logoTsvCount = tsv.rows.filter((r) => r.path.startsWith('brand/assets/logo/')).length
    const logoDiskCount = walkFiles('brand/assets/logo').length
    const logoRows = extractLicencaLogoCounts(licencaText)

    assert.ok(
      logoRows.length > 0,
      '[F9] brand/LICENCA-DA-ARTE.md must contain a table row for `brand/assets/logo/`',
    )

    const logoSum = logoRows.reduce((acc, row) => acc + row.count, 0)

    assert.ok(
      logoSum === logoTsvCount || logoSum === logoDiskCount,
      `[F9] brand/LICENCA-DA-ARTE.md logo count (${logoSum}) must equal TSV logo count (${logoTsvCount}) or disk logo count (${logoDiskCount})`,
    )

    const totalMatch = /\b(\d+)\s+arquivos\s+conferem\s+com\s+o\s+SHA-256\b/iu.exec(licencaText)

    assert.ok(
      totalMatch,
      '[F9] brand/LICENCA-DA-ARTE.md missing "<N> arquivos conferem com o SHA-256" count',
    )

    const statedTotal = Number.parseInt(totalMatch[1], 10)

    assert.equal(
      statedTotal,
      tsv.rows.length,
      `[F9] brand/LICENCA-DA-ARTE.md total SHA-256 count (${statedTotal}) must equal brand/ARTE-HASHES.tsv row count (${tsv.rows.length})`,
    )

    const leiaMe = readText('brand/assets/logo/LEIA-ME.txt')
    const missingInLeiaMe = []

    for (const spec of F8_VISUAL_CONTRACT) {
      if (!leiaMe.includes(spec.filename)) {
        missingInLeiaMe.push(spec.filename)
      }
    }

    assert.deepEqual(
      missingInLeiaMe,
      [],
      `[F9] brand/assets/logo/LEIA-ME.txt missing F8 visual filenames: ${missingInLeiaMe.join(', ')}`,
    )
  })

  it('T1-F10-1: F10 — .gitignore covers .agents/ and all required local key/secret patterns', () => {
    const rules = getGitignoreRules()
    const requiredGroups = [
      ['.agents/', '.agents'],
      ['*.pem'],
      ['*.key'],
      ['*.p12'],
      ['*.keystore'],
      ['*.jks'],
      ['google-services.json', '**/google-services.json'],
      ['GoogleService-Info.plist', '**/GoogleService-Info.plist'],
      ['credenciais.json', '**/credenciais.json'],
      [
        'arquivos-origens-aprovadas',
        'arquivos-origens-aprovadas/',
        '**/arquivos-origens-aprovadas',
      ],
    ]
    const missing = []

    for (const group of requiredGroups) {
      if (!hasGitignorePattern(rules, group)) {
        missing.push(group[0])
      }
    }

    assert.deepEqual(
      missing,
      [],
      `[F10] .gitignore is missing required ignore rules: ${missing.join(', ')}`,
    )
  })

  it('T1-F10-2: F10 — Root pnpm-lock.yaml is deleted while apps/desktop/pnpm-lock.yaml remains', () => {
    assert.equal(
      fileExists('pnpm-lock.yaml'),
      false,
      '[F10] Accidentally committed root pnpm-lock.yaml must be deleted',
    )
    assert.equal(
      fileExists('apps/desktop/pnpm-lock.yaml'),
      true,
      '[F10] Legitimate apps/desktop/pnpm-lock.yaml must be preserved',
    )
  })

  it('T1-F11-1: F11 — All 7 inherited upstream auto-triggered workflows repo-gate jobs and ios-ui guards author_association', () => {
    const violations = []

    for (const wf of getAutoTriggeredUpstreamWorkflows()) {
      violations.push(...checkUpstreamWorkflowGating(wf))
    }

    assert.deepEqual(
      violations,
      [],
      `[F11] Ungated or bypassable jobs in inherited upstream workflows:\n${formatSample(violations)}`,
    )

    const iosUiJobs = parseWorkflowJobs(readText('.github/workflows/ios-ui.yml'))
    const iosReviewGuardJob = iosUiJobs.find(
      (job) =>
        /author_association/u.test(job.ifExpr) &&
        /\bOWNER\b/u.test(job.ifExpr) &&
        /\bMEMBER\b/u.test(job.ifExpr) &&
        /\bCOLLABORATOR\b/u.test(job.ifExpr),
    )

    assert.ok(
      iosReviewGuardJob,
      '[F11] .github/workflows/ios-ui.yml must enforce review author_association (OWNER/MEMBER/COLLABORATOR) in a job if: expression',
    )
  })

  it('T1-F11-2: F11 — Webhook curl steps in ci.yml and release-failure-alert.yml guard against empty $WEBHOOK', () => {
    const targets = ['.github/workflows/ci.yml', '.github/workflows/release-failure-alert.yml']
    const unguarded = []
    let inspectedCount = 0

    for (const relPath of targets) {
      const steps = extractWebhookSteps(relPath)

      for (const step of steps) {
        if (!/\bcurl\b/u.test(step.text)) {
          continue
        }

        inspectedCount += 1

        if (!hasWebhookEmptyGuard(step.text)) {
          unguarded.push(
            `${step.file}:${step.lineNo}: curl invokes $WEBHOOK without empty-value guard`,
          )
        }
      }
    }

    assert.ok(
      inspectedCount >= 2,
      `[F11] Expected at least 2 webhook curl steps across ci.yml & release-failure-alert.yml, found ${inspectedCount}`,
    )
    assert.deepEqual(unguarded, [], `[F11] Unguarded webhook curl steps:\n${unguarded.join('\n')}`)
  })

  it('T1-F11-3: F11 — .github/workflows/mexerica-codeql.yml exists with permissions: {}, CodeQL actions, SHA-pinned uses, and no nuphos gate', () => {
    const wfPath = '.github/workflows/mexerica-codeql.yml'

    assert.ok(fileExists(wfPath), `[F11] ${wfPath} must exist`)

    const text = readText(wfPath)

    assert.match(
      text,
      /^permissions:\s*\{\s*\}\s*$/mu,
      `[F11] ${wfPath} must declare top-level least-privilege "permissions: {}"`,
    )
    assert.match(
      text,
      /github\/codeql-action\/init@/u,
      `[F11] ${wfPath} must invoke github/codeql-action/init`,
    )
    assert.match(
      text,
      /github\/codeql-action\/analyze@/u,
      `[F11] ${wfPath} must invoke github/codeql-action/analyze`,
    )
    assert.doesNotMatch(
      text,
      REPO_GATE_RE,
      `[F11] ${wfPath} is a Mexerica workflow and must NOT be gated to nuphos/nuphos`,
    )

    const usesEntries = extractUsesEntries(wfPath)

    assert.ok(usesEntries.length >= 3, `[F11] ${wfPath} must declare SHA-pinned action uses`)

    const unpinned = []

    for (const entry of usesEntries) {
      if (!entry.value.startsWith('./') && !SHA_PINNED_ACTION_RE.test(entry.value)) {
        unpinned.push(`${entry.file}:${entry.lineNo}: ${entry.value}`)
      }
    }

    assert.deepEqual(unpinned, [], `[F11] Unpinned actions in ${wfPath}:\n${unpinned.join('\n')}`)
  })

  it('T1-F12-1: F12 — .github/dependabot.yml covers /, /apps/backend, /apps/whatsapp-bridge (bun) and github-actions', () => {
    assert.ok(fileExists('.github/dependabot.yml'), '[F12] .github/dependabot.yml must exist')

    const entries = parseDependabotEntries(readText('.github/dependabot.yml'))
    const bunDirs = new Set()
    const ghaDirs = new Set()

    for (const entry of entries) {
      if (entry.ecosystem === 'bun') {
        for (const dir of entry.directories) {
          bunDirs.add(dir)
        }
      }

      if (entry.ecosystem === 'github-actions') {
        for (const dir of entry.directories) {
          ghaDirs.add(dir)
        }
      }
    }

    for (const requiredDir of ['/', '/apps/backend', '/apps/whatsapp-bridge']) {
      assert.ok(
        bunDirs.has(requiredDir),
        `[F12] .github/dependabot.yml missing bun coverage for "${requiredDir}" (found: ${[...bunDirs].join(', ')})`,
      )
    }

    assert.ok(
      ghaDirs.has('/'),
      `[F12] .github/dependabot.yml missing github-actions coverage for "/" (found: ${[...ghaDirs].join(', ')})`,
    )
  })

  it('T1-F12-2: F12 — apps/whatsapp-bridge/package.json stays GPL-3.0-only and pins @types/bun', () => {
    const pkg = readJson('apps/whatsapp-bridge/package.json')
    const typesBun = pkg.devDependencies?.['@types/bun']

    assert.equal(
      pkg.license,
      'GPL-3.0-only',
      `[F12] apps/whatsapp-bridge/package.json must keep "license": "GPL-3.0-only", got ${JSON.stringify(pkg.license)}`,
    )
    assert.ok(
      typeof typesBun === 'string' && typesBun !== 'latest' && typesBun !== '*',
      `[F12] apps/whatsapp-bridge/package.json @types/bun must be pinned (not latest/*), got ${JSON.stringify(typesBun)}`,
    )
    assert.match(
      typesBun,
      /^\^?~?\d+\.\d+\.\d+/u,
      `[F12] apps/whatsapp-bridge/package.json @types/bun must be a concrete semver version/range, got ${JSON.stringify(typesBun)}`,
    )
  })

  it('T1-F13-1: F13 — Root and all 8 Apache-2.0 workspace package.json files declare Apache-2.0 and root points to Mexerica', () => {
    const missingLicense = []

    for (const manifest of APACHE_PACKAGE_MANIFESTS) {
      const pkg = readJson(manifest.path)

      if (pkg.license !== 'Apache-2.0') {
        missingLicense.push(
          `${manifest.path}: expected "Apache-2.0", got ${JSON.stringify(pkg.license)}`,
        )
      }
    }

    assert.deepEqual(
      missingLicense,
      [],
      `[F13] Apache-2.0 license field mismatches:\n${missingLicense.join('\n')}`,
    )

    const rootPkg = readJson('package.json')
    const authorStr =
      typeof rootPkg.author === 'string' ? rootPkg.author : (rootPkg.author?.name ?? '')
    const bugsStr = typeof rootPkg.bugs === 'string' ? rootPkg.bugs : (rootPkg.bugs?.url ?? '')
    const repoStr =
      typeof rootPkg.repository === 'string' ? rootPkg.repository : (rootPkg.repository?.url ?? '')

    assert.match(
      authorStr,
      /Guilherme Vasques Ltda/u,
      `[F13] Root package.json "author" must name Guilherme Vasques Ltda, got ${JSON.stringify(rootPkg.author)}`,
    )
    assert.match(
      bugsStr,
      /guilherme-vasques-ltda\/mexerica-power\/issues/u,
      `[F13] Root package.json "bugs" must point to ${REPO_SLUG}/issues, got ${JSON.stringify(rootPkg.bugs)}`,
    )
    assert.match(
      String(rootPkg.homepage ?? ''),
      /guilherme-vasques-ltda\/mexerica-power/u,
      `[F13] Root package.json "homepage" must point to ${REPO_SLUG}, got ${JSON.stringify(rootPkg.homepage)}`,
    )
    assert.match(
      repoStr,
      /guilherme-vasques-ltda\/mexerica-power/u,
      `[F13] Root package.json "repository" must point to ${REPO_SLUG}, got ${JSON.stringify(rootPkg.repository)}`,
    )
  })

  it('T1-F13-2: F13 — Upstream Nuphos prose removed from apps/runtime and packages/design-tokens package.json descriptions', () => {
    for (const relPath of ['apps/runtime/package.json', 'packages/design-tokens/package.json']) {
      const pkg = readJson(relPath)

      assert.ok(
        typeof pkg.description === 'string' && pkg.description.trim().length > 0,
        `[F13] ${relPath} must have a non-empty description`,
      )
      assert.doesNotMatch(
        pkg.description,
        /\bnuphos\b/iu,
        `[F13] ${relPath} description still contains upstream "Nuphos" prose: ${JSON.stringify(pkg.description)}`,
      )
    }
  })

  it('T1-F13-3: F13 — deploy/helm/nuphos/Chart.yaml preserves name: nuphos and points metadata to Mexerica', () => {
    const text = readText('deploy/helm/nuphos/Chart.yaml')
    const chartName = parseTopLevelYamlValue(text, 'name')
    const description = parseTopLevelYamlValue(text, 'description')
    const home = parseTopLevelYamlValue(text, 'home')

    assert.equal(chartName, 'nuphos', '[F13] Chart.yaml MUST preserve inherited "name: nuphos"')
    assert.doesNotMatch(
      description,
      /\bnuphos\b/iu,
      `[F13] Chart.yaml description still contains Nuphos prose: ${description}`,
    )
    assert.match(
      home,
      /guilherme-vasques-ltda\/mexerica-power/u,
      `[F13] Chart.yaml home must point to ${REPO_SLUG}, got ${home}`,
    )
    assert.doesNotMatch(
      text,
      /github\.com\/nuphos\/nuphos/iu,
      '[F13] Chart.yaml must not contain github.com/nuphos/nuphos in home/sources',
    )
    assert.match(
      text,
      /sources:[\s\S]*guilherme-vasques-ltda\/mexerica-power/u,
      `[F13] Chart.yaml sources must point to ${REPO_SLUG}`,
    )
  })

  it('T1-F14-1: F14 — README.md uses light/dark <picture> hero banner, Mexeriquinhas showcase, badges, and Mermaid diagram', () => {
    assert.ok(fileExists('README.md'), '[F14] README.md must exist')

    const md = readText('README.md')
    const cleanedMd = stripHtmlComments(stripFencedCodeBlocks(md))
    const sourceTags = [...cleanedMd.matchAll(/<source\b[^>]*>/giu)].map((m) => m[0])
    const hasDarkHeroSource = sourceTags.some(
      (tag) =>
        /prefers-color-scheme:\s*dark/iu.test(tag) &&
        /readme-hero-escuro-1280x420\.png/iu.test(tag),
    )

    assert.ok(hasSection4bHeader('README.md', 5), '[F14] README.md must keep §4(b) notice at top')
    assert.match(cleanedMd, /<picture>/iu, '[F14] README.md must include a <picture> hero banner')
    assert.ok(
      hasDarkHeroSource,
      '[F14] README.md <picture> must serve readme-hero-escuro-1280x420.png for dark mode',
    )
    assert.match(
      cleanedMd,
      /readme-hero-claro-1280x420\.png/u,
      '[F14] README.md <picture> must serve readme-hero-claro-1280x420.png for light mode',
    )
    assert.match(
      cleanedMd,
      /readme-mexeriquinhas-showcase-1280x360\.png/u,
      '[F14] README.md must embed readme-mexeriquinhas-showcase-1280x360.png',
    )
    assert.match(
      md,
      /img\.shields\.io|\/badge\.svg\b/u,
      '[F14] README.md must include status/license badges',
    )
    assert.match(
      md,
      /```mermaid\b/u,
      '[F14] README.md must include a Mermaid architecture diagram block',
    )
  })

  it('T1-F14-2: F14 — README.md documents all apps & packages (incl. backend README & GPL-3.0 bridge) and accurate runtime status', () => {
    assert.ok(fileExists('README.md'), '[F14] README.md must exist')

    const md = readText('README.md')
    const hasBackendDoc =
      md.includes('apps/backend/README.md') ||
      /\]\(\s*(?:\.\/)?apps\/backend\/?(?:[\s)]|$)/u.test(md)
    const requiredMentions = [
      'apps/desktop',
      'apps/runtime',
      'apps/ios',
      'apps/android',
      'apps/cli',
      'apps/whatsapp-bridge',
      'packages/design-tokens',
      'packages/mexeriquinhas',
    ]
    const missing = hasBackendDoc ? [] : ['apps/backend/README.md']

    for (const token of requiredMentions) {
      if (!md.includes(token)) {
        missing.push(token)
      }
    }

    assert.deepEqual(
      missing,
      [],
      `[F14] README.md missing required apps/packages references: ${missing.join(', ')}`,
    )
    assert.match(
      md,
      /apps\/whatsapp-bridge[\s\S]{0,250}GPL-3\.0|GPL-3\.0[\s\S]{0,250}apps\/whatsapp-bridge/iu,
      '[F14] README.md must explicitly document GPL-3.0 boundary for apps/whatsapp-bridge',
    )
    assert.doesNotMatch(
      md,
      /Mexerica\s+does\s+not\s+publish\s+builds\s+or\s+images\s+yet/iu,
      '[F14] README.md still contains stale claim "Mexerica does not publish builds or images yet"',
    )
  })

  it('T1-F14-3: F14 — README.md links all governance files and preserves ## Working Guidelines', () => {
    assert.ok(fileExists('README.md'), '[F14] README.md must exist')

    const md = readText('README.md')
    const requiredLinks = [
      'CONTRIBUTING.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'SUPPORT.md',
      'LICENSE',
      'NOTICE',
      'TRADEMARK.md',
      'apps/whatsapp-bridge/LICENSE',
    ]
    const missing = []

    for (const target of requiredLinks) {
      if (!md.includes(target)) {
        missing.push(target)
      }
    }

    assert.deepEqual(missing, [], `[F14] README.md missing governance links: ${missing.join(', ')}`)
    assert.match(
      md,
      /^## Working Guidelines\s*$/mu,
      '[F14] README.md MUST preserve the "## Working Guidelines" heading referenced by AGENTS.md',
    )
  })

  it('T1-F15-1: F15 — CONTRIBUTING.md reflects active CI, links CoC/Support/Security/Trademark/DCO, and documents GPL-3.0 & test commands', () => {
    assert.ok(fileExists('CONTRIBUTING.md'), '[F15] CONTRIBUTING.md must exist')

    const md = readText('CONTRIBUTING.md')

    assert.ok(
      hasSection4bHeader('CONTRIBUTING.md', 5),
      '[F15] CONTRIBUTING.md must keep §4(b) header',
    )
    assert.match(
      md,
      /mexerica-pr-checks/u,
      '[F15] CONTRIBUTING.md must document active mexerica-pr-checks CI workflow',
    )
    assert.match(md, /CODE_OF_CONDUCT\.md/u, '[F15] CONTRIBUTING.md must link CODE_OF_CONDUCT.md')
    assert.match(md, /SUPPORT\.md/u, '[F15] CONTRIBUTING.md must link SUPPORT.md')
    assert.match(md, /SECURITY\.md/u, '[F15] CONTRIBUTING.md must link SECURITY.md')
    assert.match(md, /TRADEMARK\.md/u, '[F15] CONTRIBUTING.md must link TRADEMARK.md')
    assert.match(md, /\bDCO\b/u, '[F15] CONTRIBUTING.md must reference DCO')
    assert.match(
      md,
      /git commit (?:-s|--signoff)\b/u,
      '[F15] CONTRIBUTING.md must document git commit -s / --signoff sign-off',
    )
    assert.match(
      md,
      /apps\/whatsapp-bridge[\s\S]{0,200}GPL-3\.0|GPL-3\.0[\s\S]{0,200}apps\/whatsapp-bridge/iu,
      '[F15] CONTRIBUTING.md must document apps/whatsapp-bridge GPL-3.0 boundary',
    )
    assert.match(md, /bun run test/u, '[F15] CONTRIBUTING.md must document root "bun run test"')
    assert.match(md, /cargo test/u, '[F15] CONTRIBUTING.md must document "cargo test"')
  })

  it('T1-F15-2: F15 — .github/ISSUE_TEMPLATE/config.yml routes to Security Advisories, Discussions, and docs/support', () => {
    const cfg = readText('.github/ISSUE_TEMPLATE/config.yml')

    assert.match(
      cfg,
      /contact_links:/u,
      '[F15] ISSUE_TEMPLATE/config.yml must define contact_links',
    )
    assert.match(
      cfg,
      /guilherme-vasques-ltda\/mexerica-power\/security\/advisories\/new/u,
      '[F15] ISSUE_TEMPLATE/config.yml must route security reports to Private Security Advisories',
    )
    assert.match(
      cfg,
      /guilherme-vasques-ltda\/mexerica-power\/discussions/u,
      '[F15] ISSUE_TEMPLATE/config.yml must route questions to GitHub Discussions',
    )
    assert.match(
      cfg,
      /(?:SUPPORT\.md|openwiki|README\.md)/u,
      '[F15] ISSUE_TEMPLATE/config.yml must include a documentation or support contact link',
    )
    assert.doesNotMatch(
      cfg,
      /nuphos\/nuphos/iu,
      '[F15] ISSUE_TEMPLATE/config.yml must contain zero nuphos/nuphos URLs',
    )
  })

  it('T1-F16-1: F16 — apps/backend/README.md exists with typecheck, lint, test, and .env.example docs', () => {
    const relPath = 'apps/backend/README.md'

    assert.ok(fileExists(relPath), `[F16] ${relPath} must exist`)

    const text = readText(relPath)

    assert.ok(
      text.trim().length >= 400,
      `[F16] ${relPath} must be substantive (>= 400 chars), got ${text.trim().length}`,
    )
    assert.match(text, /bun run typecheck/u, `[F16] ${relPath} must document "bun run typecheck"`)
    assert.match(text, /bun run lint/u, `[F16] ${relPath} must document "bun run lint"`)
    assert.match(text, /bun test/u, `[F16] ${relPath} must document "bun test"`)
    assert.match(text, /\.env\.example/u, `[F16] ${relPath} must reference .env.example`)
  })

  it('T1-F16-2: F16 — M4 sub-docs and deploy docs eliminate targeted stale upstream endpoints, buckets, and Nuphos Cloud copy', () => {
    const checks = [
      {
        file: 'apps/desktop/README.md',
        banned: [
          /release\/mac-arm64\/Nuphos\.app/u,
          /s3:\/\/nuphos-releases/iu,
          /nuphos-releases\.s3\.amazonaws\.com/iu,
        ],
      },
      {
        file: 'apps/runtime/README.md',
        banned: [
          /git\s+clone\s+https:\/\/github\.com\/nuphos\/nuphos/iu,
          /github\.com\/nuphos\/nuphos\/releases/iu,
          /ghcr\.io\/nuphos\/runtime/iu,
          /grant\s+nuphos\/nuphos\s+Actions\s+access/iu,
        ],
      },
      {
        file: 'apps/android/README.md',
        banned: [/Use\s+Nuphos\s+Cloud/iu, /targets\s+Nuphos\s+Cloud/iu],
      },
      {
        file: 'deploy/compose/README.md',
        banned: [
          /telemetry\.nuphos\.ai/iu,
          /Use\s+Nuphos\s+Cloud/iu,
          /\/Applications\/Nuphos\.app/u,
        ],
      },
      {
        file: 'packages/design-tokens/README.md',
        banned: [/for\s+every\s+Nuphos\s+surface/iu],
      },
      {
        file: 'docs/releases.md',
        banned: [/ghcr\.io\/nuphos\/backend/iu],
      },
    ]
    const violations = []

    for (const check of checks) {
      assert.ok(fileExists(check.file), `[F16] ${check.file} must exist`)

      const text = readText(check.file)

      for (const re of check.banned) {
        if (re.test(text)) {
          violations.push(`${check.file}: matched stale upstream pattern ${re}`)
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `[F16] Stale upstream endpoints/buckets/copy found:\n${violations.join('\n')}`,
    )
  })

  it('T1-F16-3: F16 — M4 deploy docs & configs eliminate stale private-repo/package disclaimers', () => {
    const violations = []

    for (const relPath of PRIVATE_REPO_DISCLAIMER_FILES) {
      assert.ok(fileExists(relPath), `[F16] ${relPath} must exist`)

      const text = normalizeLf(readText(relPath))

      for (const pattern of PRIVATE_REPO_DISCLAIMER_PATTERNS) {
        for (const match of text.matchAll(pattern)) {
          const lineNo = text.slice(0, match.index).split('\n').length
          const snippet = match[0].replaceAll(/\s+/gu, ' ').trim()

          violations.push(`${relPath}:${lineNo}: ${snippet}`)
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `[F16] Stale private-repo/package disclaimers found (${violations.length}):\n${violations.join('\n')}`,
    )
  })

  it('T1-F17-1: F17 — Root NOTICE documents apps/whatsapp-bridge (GPL-3.0) boundary', () => {
    const notice = readText('NOTICE')

    assert.match(
      notice,
      /apps\/whatsapp-bridge/u,
      '[F17] Root NOTICE must document apps/whatsapp-bridge',
    )
    assert.match(
      notice,
      /apps\/whatsapp-bridge[\s\S]{0,300}GPL-3\.0|GPL-3\.0[\s\S]{0,300}apps\/whatsapp-bridge/iu,
      '[F17] Root NOTICE must document the GPL-3.0 license boundary for apps/whatsapp-bridge',
    )
  })

  it('T1-F17-2: F17 — Root NOTICE preserves exact 18-line Zeabur Inc. attribution block after 80-hyphen separator', () => {
    const notice = normalizeLf(readText('NOTICE'))
    const parts = notice.split(NOTICE_SEPARATOR)

    assert.equal(
      parts.length,
      2,
      '[F17] Root NOTICE must contain the 80-hyphen separator dividing Mexerica and Zeabur blocks',
    )
    assert.equal(
      parts[1].trim(),
      ZEABUR_NOTICE_BLOCK,
      '[F17] Root NOTICE upstream Zeabur Inc. attribution block after 80-hyphen separator was altered',
    )
  })

  it('T1-F18-1: F18 — Open-Source Launch Runbook exists and covers all 10 Track B operational steps', () => {
    assert.ok(fileExists(LAUNCH_RUNBOOK_PATH), `[F18] ${LAUNCH_RUNBOOK_PATH} must exist`)

    const text = readText(LAUNCH_RUNBOOK_PATH)
    const nonEmptyLines = normalizeLf(text)
      .split('\n')
      .filter((l) => l.trim().length > 0).length

    assert.ok(
      text.length >= 1500 && nonEmptyLines >= 40,
      `[F18] ${LAUNCH_RUNBOOK_PATH} must be substantive (>= 1500 chars & >= 40 non-empty lines), got ${text.length} chars / ${nonEmptyLines} lines`,
    )

    const missingSteps = checkRunbookTrackBSteps(text)

    assert.deepEqual(
      missingSteps,
      [],
      `[F18] ${LAUNCH_RUNBOOK_PATH} is missing Track B operational steps:\n${missingSteps.join('\n')}`,
    )
  })

  it('T1-F18-2: F18 — Launch Runbook covers >= 3 OSS ecosystem programs and Ltda/commercial-entity caveats', () => {
    assert.ok(fileExists(LAUNCH_RUNBOOK_PATH), `[F18] ${LAUNCH_RUNBOOK_PATH} must exist`)

    const text = readText(LAUNCH_RUNBOOK_PATH)
    const programs = countMatchedOssPrograms(text)

    assert.ok(
      programs.length >= 3,
      `[F18] ${LAUNCH_RUNBOOK_PATH} must cover >= 3 OSS ecosystem programs/benefits, found ${programs.length} (${programs.join(', ')})`,
    )
    assert.ok(
      hasCommercialEntityCaveat(text),
      `[F18] ${LAUNCH_RUNBOOK_PATH} must discuss Ltda/commercial-entity eligibility caveats for OSS programs (beyond repo slug)`,
    )
  })
})

// ============================================================================
// Tier 2 — Boundary, Negative & Corner Cases
// ============================================================================

describe('Tier 2 — Boundary, Negative & Corner Cases', () => {
  it('T2-1: Negative — Root LICENSE contains zero abridged §6/§9 wording or Zeabur appendix copyright', () => {
    const lf = normalizeLf(readText('LICENSE'))
    const sections = extractApacheSections(lf)

    assert.ok(sections, '[F1] Root LICENSE missing Apache-2.0 sections')
    assert.doesNotMatch(
      lf,
      /except\s+as\s+required\s+for\s+describing/u,
      '[F1] Root LICENSE still has abridged §6 missing "reasonable and customary use in"',
    )
    assert.doesNotMatch(
      lf,
      /You\s+may\s+accept\s+and\s+charge\s+a\s+fee\s+for,\s+or\s+grant\s+additional\s+rights/u,
      '[F1] Root LICENSE still has abridged §9 wording',
    )
    assert.doesNotMatch(
      sections.appendix,
      /Copyright\s+2026\s+Zeabur/iu,
      '[F1] Root LICENSE Appendix must not hardcode "Copyright 2026 Zeabur"',
    )
  })

  it('T2-2: Negative — TRADEMARK.md contains zero abridged §6 quote and preserves Zeabur non-affiliation disclaimer', () => {
    const text = stripHtmlComments(readText('TRADEMARK.md'))

    assert.doesNotMatch(
      text,
      /except\s+as\s+required\s+for\s+describing/u,
      '[F2] TRADEMARK.md still contains abridged §6 text missing "reasonable and customary use in"',
    )
    assert.match(
      text,
      /not\s+affiliated\s+with|not\s+endorsed\s+by|não\s+é\s+afiliad/iu,
      '[F2] TRADEMARK.md must preserve non-affiliation / non-endorsement disclaimer regarding Zeabur Inc.',
    )
  })

  it('T2-3: Boundary — CODE_OF_CONDUCT.md contains zero unfilled Contributor Covenant placeholders', () => {
    assert.ok(fileExists('CODE_OF_CONDUCT.md'), '[F3] CODE_OF_CONDUCT.md must exist')

    const text = readText('CODE_OF_CONDUCT.md')
    const forbidden = [
      /\[INSERT CONTACT METHOD\]/iu,
      /\[INSERT EMAIL ADDRESS\]/iu,
      /\[INSERT [A-Z _]+\]/u,
      /\bexample\.com\b/iu,
      /\b(?:TODO|TBD|FIXME)\b/u,
    ]
    const hits = []

    for (const re of forbidden) {
      if (re.test(text)) {
        hits.push(String(re))
      }
    }

    assert.deepEqual(
      hits,
      [],
      `[F3] CODE_OF_CONDUCT.md contains unfilled template placeholders: ${hits.join(', ')}`,
    )
  })

  it('T2-4: Boundary — .github/CODEOWNERS has valid pattern and owner syntax on every non-comment line', () => {
    assert.ok(fileExists('.github/CODEOWNERS'), '[F4] .github/CODEOWNERS must exist')

    const lines = normalizeLf(readText('.github/CODEOWNERS')).split('\n')
    const handleRe = /^@[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)?$/iu
    const invalidLines = []
    let ruleCount = 0

    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim()

      if (!trimmed || trimmed.startsWith('#')) {
        continue
      }

      ruleCount += 1
      const tokens = trimmed.split(/\s+/u)

      if (tokens.length < 2) {
        invalidLines.push(`line ${i + 1}: missing owner for pattern "${tokens[0]}"`)
        continue
      }

      for (const owner of tokens.slice(1)) {
        if (!handleRe.test(owner) && !isValidEmailAddress(owner)) {
          invalidLines.push(`line ${i + 1}: invalid CODEOWNERS owner token "${owner}"`)
        }
      }
    }

    assert.ok(ruleCount >= 1, '[F4] .github/CODEOWNERS must define at least one ownership rule')
    assert.deepEqual(
      invalidLines,
      [],
      `[F4] Invalid .github/CODEOWNERS lines:\n${invalidLines.join('\n')}`,
    )
  })

  it('T2-5: Corner Case — All 21 modified Android strings*.xml files pass pure-JS XML well-formedness & <?xml byte-0 prolog check', () => {
    const errors = []

    for (const relPath of F5_ANDROID_XML_FILES) {
      if (!fileExists(relPath)) {
        errors.push(`${relPath}: file missing`)
        continue
      }

      errors.push(...validateXmlWellFormed(relPath, readText(relPath), 'resources'))
    }

    assert.deepEqual(
      errors,
      [],
      `[F5] Android XML well-formedness / prolog failures:\n${formatSample(errors)}`,
    )
  })

  it('T2-6: Negative — Zero dangling references to deleted root assets/ files across docs and .github/', () => {
    const scanFiles = [...SECRET_SCAN_DOCS, ...getAllWorkflowFiles()]
    const seen = new Set()
    const hits = []

    for (const relPath of scanFiles) {
      if (seen.has(relPath) || !fileExists(relPath)) {
        continue
      }

      seen.add(relPath)
      const text = readText(relPath)

      for (const deletedAsset of F6_DELETED_ROOT_ASSETS) {
        if (text.includes(deletedAsset)) {
          hits.push(`${relPath}: dangling reference to deleted ${deletedAsset}`)
        }
      }
    }

    assert.deepEqual(
      hits,
      [],
      `[F6] Dangling references to deleted root assets/ files:\n${hits.join('\n')}`,
    )
  })

  it('T2-7: Boundary — Desktop public/ preserves inherited Mexerica apps/desktop/public/nuphos-icon.png as valid PNG', () => {
    const info = inspectPng('apps/desktop/public/nuphos-icon.png')

    assert.ok(
      info.exists && info.valid,
      `[F7] Inherited Mexerica icon apps/desktop/public/nuphos-icon.png must remain a valid PNG: ${info.errors.join('; ')}`,
    )
  })

  it('T2-8: Boundary — All 4 F8 PNGs pass strict binary PNG validation, aspect ratios, and size bounds', () => {
    const errors = []

    for (const spec of F8_VISUAL_CONTRACT) {
      const info = inspectPng(spec.path)

      if (!info.valid) {
        errors.push(...info.errors)
        continue
      }

      const expectedRatio = spec.width / spec.height
      const actualRatio = info.width / info.height

      if (Math.abs(actualRatio - expectedRatio) > 0.001) {
        errors.push(
          `${spec.path}: aspect ratio mismatch (expected ${expectedRatio.toFixed(3)}, got ${actualRatio.toFixed(3)})`,
        )
      }

      if (info.bytes >= 1_048_576) {
        errors.push(`${spec.path}: ${info.bytes} bytes exceeds 1 MB limit`)
      }
    }

    assert.deepEqual(
      errors,
      [],
      `[F8] Strict binary PNG validation failures:\n${errors.join('\n')}`,
    )
  })

  it('T2-9: Boundary — brand/ARTE-HASHES.tsv has zero duplicates, tracks all brand/assets/ art, and LICENCA-DA-ARTE.md has no stale 90/711', () => {
    const tsv = parseArteHashesTsv()

    assert.deepEqual(
      tsv.duplicates,
      [],
      `[F9] Duplicate paths in brand/ARTE-HASHES.tsv:\n${formatSample(tsv.duplicates)}`,
    )

    const diskAssets = walkFiles('brand/assets')
    const untracked = []

    for (const relPath of diskAssets) {
      if (BRAND_LEDGER_EXCLUDED.has(relPath)) {
        continue
      }

      if (!tsv.seenPaths.has(relPath)) {
        untracked.push(relPath)
      }
    }

    assert.deepEqual(
      untracked,
      [],
      `[F9] Disk assets under brand/assets/ missing from brand/ARTE-HASHES.tsv:\n${formatSample(untracked)}`,
    )

    const licenca = readText('brand/LICENCA-DA-ARTE.md')

    assert.doesNotMatch(
      licenca,
      /\|\s*`brand\/assets\/logo\/`\s*\|\s*90\s*\|/u,
      '[F9] brand/LICENCA-DA-ARTE.md still has stale logo count 90',
    )
    assert.doesNotMatch(
      licenca,
      /\b711\s+arquivos\b/iu,
      '[F9] brand/LICENCA-DA-ARTE.md still has stale total count 711 arquivos',
    )
  })

  it('T2-10: Negative — Zero sensitive files tracked in git ls-files while apps/backend/.env.example stays tracked', () => {
    const tracked = gitLsFiles()
    const trackedSet = new Set(tracked)
    const sensitivePatterns = [
      /^\.agents\//u,
      /^pnpm-lock\.yaml$/u,
      /\.(?:pem|key|p12|keystore|jks)$/u,
      /(?:^|\/)google-services\.json$/u,
      /(?:^|\/)GoogleService-Info\.plist$/u,
      /(?:^|\/)credenciais\.json$/u,
      /(?:^|\/)arquivos-origens-aprovadas$/u,
    ]
    const fixtureAllowRe = /(?:^|\/)(?:testdata|fixtures|__fixtures__)\//u
    const leaks = []

    for (const relPath of tracked) {
      if (!fileExists(relPath) || fixtureAllowRe.test(relPath)) {
        continue
      }

      if (isForbiddenTrackedEnvFile(relPath) || sensitivePatterns.some((re) => re.test(relPath))) {
        leaks.push(relPath)
      }
    }

    assert.deepEqual(
      leaks,
      [],
      `[F10] Sensitive or forbidden files are tracked by git:\n${formatSample(leaks)}`,
    )
    assert.ok(
      trackedSet.has('apps/backend/.env.example'),
      '[F10] apps/backend/.env.example must remain tracked by git',
    )
  })

  it('T2-11: Corner Case — Zero pull_request_target, 100% 40-hex SHA-pinned uses:, and zero || bypasses across workflows', () => {
    const prTargetHits = []

    for (const relPath of getAllWorkflowFiles()) {
      const lines = normalizeLf(readText(relPath)).split('\n')

      for (let i = 0; i < lines.length; i += 1) {
        const cleaned = stripYamlLineComment(lines[i])

        if (/\bpull_request_target\b/u.test(cleaned)) {
          prTargetHits.push(`${relPath}:${i + 1}: ${cleaned.trim()}`)
        }
      }
    }

    assert.deepEqual(
      prTargetHits,
      [],
      `[F11] Forbidden pull_request_target trigger found:\n${prTargetHits.join('\n')}`,
    )

    const unpinned = []

    for (const relPath of collectActionYamlFiles()) {
      for (const entry of extractUsesEntries(relPath)) {
        if (entry.value.startsWith('./')) {
          continue
        }

        if (entry.value.startsWith('docker://')) {
          if (!DOCKER_PINNED_ACTION_RE.test(entry.value)) {
            unpinned.push(`${entry.file}:${entry.lineNo}: ${entry.value}`)
          }

          continue
        }

        if (!SHA_PINNED_ACTION_RE.test(entry.value)) {
          unpinned.push(`${entry.file}:${entry.lineNo}: ${entry.value}`)
        }
      }
    }

    assert.deepEqual(
      unpinned,
      [],
      `[F11] Non-SHA-pinned external uses: references found:\n${formatSample(unpinned)}`,
    )

    assert.equal(
      isSafelyRepoGated("github.repository == 'nuphos/nuphos' && a || b"),
      false,
      '[F11] Self-check: top-level || bypass must be rejected by repo-gate validator',
    )
    assert.equal(
      isSafelyRepoGated("${{ (github.repository == 'nuphos/nuphos' && a || b) }}"),
      false,
      '[F11] Self-check: outer-parenthesized || bypass must be rejected by repo-gate validator',
    )
    assert.equal(
      isSafelyRepoGated("!(github.repository == 'nuphos/nuphos')"),
      false,
      '[F11] Self-check: negated repo-gate must be rejected by repo-gate validator',
    )
    assert.equal(
      isSafelyRepoGated("a && (true || github.repository == 'nuphos/nuphos')"),
      false,
      '[F11] Self-check: nested (true || repo) bypass must be rejected by repo-gate validator',
    )
    assert.equal(
      isSafelyRepoGated("github.repository == 'nuphos/nuphos' && (a || b)"),
      true,
      '[F11] Self-check: parenthesized (a || b) under repo-gate must pass validator',
    )

    const syntheticMultiLineJobs = parseWorkflowJobs(
      [
        'jobs:',
        '  plain:',
        "    if: github.repository == 'nuphos/nuphos'",
        "      || github.event_name == 'push'",
        '    runs-on: ubuntu-latest',
        '  empty-needs:',
        '    needs: []',
        '    runs-on: ubuntu-latest',
      ].join('\n'),
    )

    assert.equal(
      isSafelyRepoGated(syntheticMultiLineJobs[0]?.ifExpr),
      false,
      '[F11] Self-check: multi-line plain scalar || bypass must be rejected',
    )
    assert.equal(
      jobRequiresRepoGate(syntheticMultiLineJobs[1]),
      true,
      '[F11] Self-check: job with empty needs: [] must still require repo-gate',
    )
  })

  it('T2-12: Boundary — apps/whatsapp-bridge @types/bun pin matches apps/whatsapp-bridge/bun.lock', () => {
    const pkg = readJson('apps/whatsapp-bridge/package.json')
    const pkgRange = pkg.devDependencies?.['@types/bun']
    const lockText = readText('apps/whatsapp-bridge/bun.lock')
    const pkgCore = extractSemverCore(pkgRange)

    assert.ok(
      pkgCore.length > 0,
      `[F12] apps/whatsapp-bridge/package.json @types/bun must be a concrete semver, got ${JSON.stringify(pkgRange)}`,
    )

    const wsMatch = /"devDependencies":\s*\{[\s\S]*?"@types\/bun":\s*"([^"]+)"/u.exec(lockText)

    assert.ok(wsMatch, '[F12] apps/whatsapp-bridge/bun.lock missing workspace @types/bun entry')
    assert.equal(
      wsMatch[1],
      pkgRange,
      `[F12] apps/whatsapp-bridge/bun.lock workspace @types/bun (${wsMatch[1]}) disagrees with package.json (${pkgRange})`,
    )

    const resolvedMatch = /"@types\/bun":\s*\["@types\/bun@([^"]+)"/u.exec(lockText)

    assert.ok(
      resolvedMatch,
      '[F12] apps/whatsapp-bridge/bun.lock missing resolved @types/bun package',
    )
    assert.equal(
      pkgCore.split('.')[0],
      resolvedMatch[1].split('.')[0],
      `[F12] @types/bun major version (${pkgCore}) incompatible with bun.lock resolved version (${resolvedMatch[1]})`,
    )
  })

  it('T2-13: Guardrail — Inherited technical identifiers are preserved per .kody/rules/nomes-internos.md', () => {
    const mismatches = []

    for (const manifest of APACHE_PACKAGE_MANIFESTS) {
      const pkg = readJson(manifest.path)

      if (pkg.name !== manifest.name) {
        mismatches.push(`${manifest.path}: expected name "${manifest.name}", got "${pkg.name}"`)
      }
    }

    const eslintRulesPkg = readJson('eslint-rules/package.json')

    if (eslintRulesPkg.name !== '@nuphos/eslint-rules') {
      mismatches.push(
        `eslint-rules/package.json: expected "@nuphos/eslint-rules", got "${eslintRulesPkg.name}"`,
      )
    }

    if (eslintRulesPkg.license !== undefined && eslintRulesPkg.license !== 'Apache-2.0') {
      mismatches.push(`eslint-rules/package.json: unexpected license "${eslintRulesPkg.license}"`)
    }

    const bridgePkg = readJson('apps/whatsapp-bridge/package.json')

    if (bridgePkg.name !== 'mexerica-whatsapp-bridge') {
      mismatches.push(
        `apps/whatsapp-bridge/package.json: expected "mexerica-whatsapp-bridge", got "${bridgePkg.name}"`,
      )
    }

    assert.ok(
      fileExists('deploy/helm/nuphos/Chart.yaml'),
      '[F13] Inherited Helm chart path deploy/helm/nuphos/Chart.yaml must be preserved',
    )
    assert.equal(
      parseTopLevelYamlValue(readText('deploy/helm/nuphos/Chart.yaml'), 'name'),
      'nuphos',
      '[F13] deploy/helm/nuphos/Chart.yaml must preserve "name: nuphos"',
    )
    assert.deepEqual(
      mismatches,
      [],
      `[F13] Inherited technical identifiers were modified:\n${mismatches.join('\n')}`,
    )
  })

  it('T2-14: Corner Case — Zero broken local file links, images, or GFM Unicode #anchors across governance & launch docs', () => {
    const violations = []

    for (const relPath of LINK_CHECK_DOCS) {
      if (!fileExists(relPath)) {
        violations.push(`${relPath}: required document does not exist`)
        continue
      }

      violations.push(...validateMarkdownLinks(relPath))
    }

    assert.deepEqual(
      violations,
      [],
      `[F14-F18] Broken Markdown links, images, or anchors (${violations.length}):\n${formatSample(violations)}`,
    )
  })

  it('T2-15: Negative — CONTRIBUTING.md has zero stale "no CI" claims and .github/ templates have zero nuphos/nuphos URLs', () => {
    const contributing = readText('CONTRIBUTING.md')

    assert.doesNotMatch(
      contributing,
      /do\s+not\s+run\s+CI\s+(?:here\s+)?today/iu,
      '[F15] CONTRIBUTING.md still contains stale "do not run CI today" disclaimer',
    )

    for (const relPath of [
      '.github/ISSUE_TEMPLATE/config.yml',
      '.github/ISSUE_TEMPLATE/bug_report.yml',
      '.github/ISSUE_TEMPLATE/feature_request.yml',
      '.github/pull_request_template.md',
    ]) {
      assert.doesNotMatch(
        readText(relPath),
        /nuphos\/nuphos/iu,
        `[F15] ${relPath} must not contain upstream nuphos/nuphos URLs`,
      )
    }
  })

  it('T2-16: Negative — High-confidence secret scan across governance/docs/env.exemplo/workflows yields zero real leaks', () => {
    const syntheticPat = ['ghp', '_', 'a'.repeat(36)].join('')
    const syntheticSafeGoogle = ['AIza', 'FictionalKeyForCiOnly', '0'.repeat(14)].join('')
    const selfHits = scanSecretsInText(
      '<self-test>',
      `${syntheticPat} ${syntheticSafeGoogle} real-disk-shots`,
    )

    assert.equal(
      selfHits.length,
      1,
      `[F16] Secret scanner self-test expected 1 finding (synthetic PAT only), got ${selfHits.length}: ${selfHits.join('; ')}`,
    )

    const scanTargets = [...new Set([...SECRET_SCAN_DOCS, ...getAllWorkflowFiles()])]
    const findings = []

    for (const relPath of scanTargets) {
      if (!fileExists(relPath)) {
        continue
      }

      findings.push(...scanSecretsInText(relPath, readText(relPath)))
    }

    assert.ok(
      fileExists('deploy/mexerica/env.exemplo'),
      '[F16] deploy/mexerica/env.exemplo must exist',
    )

    const envExemploLines = normalizeLf(readText('deploy/mexerica/env.exemplo')).split('\n')

    for (let i = 0; i < envExemploLines.length; i += 1) {
      const line = envExemploLines[i].trim()

      if (!line || line.startsWith('#')) {
        continue
      }

      const secretAssign =
        /^([A-Z0-9_]*(?:KEY|TOKEN|SECRET|SECRETA|CHAVE|PASSWORD|SENHA)[A-Z0-9_]*)=(.*)$/u.exec(line)

      if (secretAssign) {
        const withoutComment = stripEnvInlineComment(secretAssign[2].trim())
        const normalizedVal =
          withoutComment === '""' || withoutComment === "''" ? '' : withoutComment

        if (normalizedVal && !/^<[^>]+>$/u.test(normalizedVal) && normalizedVal !== 'false') {
          findings.push(
            `deploy/mexerica/env.exemplo:${i + 1}: non-empty secret value for ${secretAssign[1]}`,
          )
        }
      }
    }

    assert.deepEqual(
      findings,
      [],
      `[F16] Potential secrets found (${findings.length}):\n${formatSample(findings)}`,
    )
  })

  it('T2-17: Negative — README.md has zero Nuphos brand leakage outside code spans and License/Attribution section', () => {
    assert.ok(fileExists('README.md'), '[F14] README.md must exist')

    const leaks = findReadmeNuphosLeakLines(readText('README.md'))

    assert.deepEqual(
      leaks,
      [],
      `[F14] Nuphos brand leakage in README.md prose outside code/License sections:\n${formatSample(leaks)}`,
    )
  })

  it('T2-18: Guardrail — Protected files (.prettierignore, openwiki/, DCO) remain intact', () => {
    assert.ok(fileExists('.prettierignore'), '[Guardrail] .prettierignore must exist')
    assert.match(
      readText('.prettierignore'),
      /brand\/LICENCA-DA-ARTE\.md/u,
      '[Guardrail] .prettierignore must continue protecting brand/LICENCA-DA-ARTE.md',
    )
    assert.ok(fileExists('openwiki/quickstart.md'), '[Guardrail] openwiki/quickstart.md must exist')
    assert.ok(fileExists('openwiki/index.md'), '[Guardrail] openwiki/index.md must exist')
    assert.ok(fileExists('DCO'), '[Guardrail] Root DCO file must exist')
  })
})

// ============================================================================
// Tier 3 — Cross-Feature Interactions
// ============================================================================

describe('Tier 3 — Cross-Feature Interactions', () => {
  it('T3-1: F1 <-> F2 — TRADEMARK.md blockquote §6 matches root LICENSE §6 verbatim', () => {
    const rootS6 = extractCanonicalSection6(readText('LICENSE'))
    const quotes = extractMarkdownBlockquotes(readText('TRADEMARK.md'))

    assert.ok(rootS6.length > 50, '[F1/F2] Could not extract §6 from root LICENSE')
    assert.ok(
      quotes.some((q) => q.includes(rootS6)),
      `[F1/F2] TRADEMARK.md blockquote does not match root LICENSE §6 verbatim:\n${rootS6}`,
    )
  })

  it('T3-2: F1 <-> F13 <-> F17 — Multi-license consistency across LICENSE, manifests, bridge, openab, and NOTICE', () => {
    const rootLicense = readText('LICENSE')
    const bridgeLicense = readText('apps/whatsapp-bridge/LICENSE')
    const openabLicense = readText('apps/runtime/openab/LICENSE')
    const notice = readText('NOTICE')

    assert.match(rootLicense, /Apache License/u, '[F1/F13/F17] Root LICENSE must be Apache-2.0')
    assert.match(
      bridgeLicense,
      /GNU GENERAL PUBLIC LICENSE[\s\S]{0,120}Version 3/iu,
      '[F1/F13/F17] apps/whatsapp-bridge/LICENSE must be GPL-3.0',
    )
    assert.match(
      openabLicense,
      /MIT License/iu,
      '[F1/F13/F17] apps/runtime/openab/LICENSE must be MIT',
    )

    for (const manifest of APACHE_PACKAGE_MANIFESTS) {
      assert.equal(
        readJson(manifest.path).license,
        'Apache-2.0',
        `[F1/F13/F17] ${manifest.path} must declare Apache-2.0`,
      )
    }

    assert.equal(
      readJson('apps/whatsapp-bridge/package.json').license,
      'GPL-3.0-only',
      '[F1/F13/F17] apps/whatsapp-bridge/package.json must declare GPL-3.0-only',
    )
    assert.match(notice, /Apache/u, '[F1/F13/F17] NOTICE must reference Apache-2.0')
    assert.match(notice, /GPL-3\.0/iu, '[F1/F13/F17] NOTICE must reference GPL-3.0')
    assert.match(notice, /MIT License/u, '[F1/F13/F17] NOTICE must reference MIT License')
  })

  it('T3-3: F2 <-> F9 — TRADEMARK.md Rule B categories align with brand/LICENCA-DA-ARTE.md', () => {
    const licenca = readText('brand/LICENCA-DA-ARTE.md')
    const trademark = stripHtmlComments(readText('TRADEMARK.md'))
    const misaligned = []

    for (const assetPath of RULE_B_PATHS) {
      if (licenca.includes(assetPath) && !trademark.includes(assetPath)) {
        misaligned.push(assetPath)
      }
    }

    assert.deepEqual(
      misaligned,
      [],
      `[F2/F9] Rule B paths present in brand/LICENCA-DA-ARTE.md but missing from TRADEMARK.md: ${misaligned.join(', ')}`,
    )
  })

  it('T3-4: F3 <-> F4 <-> F14 <-> F15 — Complete governance discovery graph', () => {
    const readme = readText('README.md')
    const contributing = readText('CONTRIBUTING.md')
    const issueCfg = readText('.github/ISSUE_TEMPLATE/config.yml')
    const prTemplate = readText('.github/pull_request_template.md')

    for (const doc of [
      'CONTRIBUTING.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'SUPPORT.md',
      'LICENSE',
      'NOTICE',
      'TRADEMARK.md',
    ]) {
      assert.ok(readme.includes(doc), `[F3/F4/F14] README.md must link ${doc}`)
    }

    for (const doc of ['CODE_OF_CONDUCT.md', 'SUPPORT.md', 'SECURITY.md', 'TRADEMARK.md', 'DCO']) {
      assert.ok(contributing.includes(doc), `[F3/F4/F15] CONTRIBUTING.md must link ${doc}`)
    }

    assert.match(
      issueCfg,
      /security\/advisories\/new/u,
      '[F4/F15] ISSUE_TEMPLATE/config.yml must link security advisories',
    )
    assert.match(
      issueCfg,
      /discussions/u,
      '[F4/F15] ISSUE_TEMPLATE/config.yml must link GitHub Discussions',
    )
    assert.match(
      prTemplate,
      /SECURITY\.md/u,
      '[F15] pull_request_template.md must link SECURITY.md',
    )
    assert.match(
      prTemplate,
      /git commit -s|Signed-off-by|DCO/u,
      '[F15] pull_request_template.md must include DCO sign-off checklist',
    )
  })

  it('T3-5: F5 <-> F17 — Root NOTICE modified-file ledger matches §4(b) headers across all non-openwiki comment-capable files', () => {
    const noticeText = readText('NOTICE')
    const listedFiles = parseNoticeTopListedFiles(noticeText)

    assert.ok(
      listedFiles.length >= 700,
      `[F5/F17] Expected >= 700 existing listed files in root NOTICE, found ${listedFiles.length}`,
    )

    const missingHeaders = []

    for (const relPath of listedFiles) {
      if (relPath.startsWith('openwiki/')) {
        continue
      }

      if (NON_COMMENT_EXTENSIONS.has(extname(relPath).toLowerCase())) {
        continue
      }

      if (NON_COMMENT_BASENAMES.has(basename(relPath)) || NON_COMMENT_PATHS.has(relPath)) {
        continue
      }

      if (!hasSection4bHeader(relPath, 15)) {
        missingHeaders.push(relPath)
      }
    }

    assert.deepEqual(
      missingHeaders,
      [],
      `[F5/F17] NOTICE-listed comment-capable files missing §4(b) header (${missingHeaders.length}):\n${formatSample(missingHeaders)}`,
    )
  })

  it('T3-6: F6 <-> F8 <-> F14 — README.md local visuals reference ONLY valid F8 PNGs in brand/ARTE-HASHES.tsv, never assets/', () => {
    assert.ok(fileExists('README.md'), '[F6/F8/F14] README.md must exist')

    const tsv = parseArteHashesTsv()
    const images = collectReadmeImageTargets(readText('README.md'))
    const localImages = images
      .filter((img) => !/^https?:\/\//iu.test(img))
      .map((img) => img.split(/[?#]/u)[0].replace(/^\.\//u, ''))

    assert.ok(localImages.length >= 3, '[F6/F8/F14] README.md must embed local Mexerica visuals')

    const issues = []

    for (const imgPath of localImages) {
      if (imgPath.startsWith('assets/')) {
        issues.push(`README.md still references deleted root assets/: ${imgPath}`)
      }

      if (!fileExists(imgPath)) {
        issues.push(`README.md references non-existent local image: ${imgPath}`)
      }

      if (imgPath.startsWith('brand/') && !tsv.seenPaths.has(imgPath)) {
        issues.push(`README.md brand image not registered in brand/ARTE-HASHES.tsv: ${imgPath}`)
      }
    }

    for (const requiredImg of [
      'brand/assets/logo/06-web-e-redes/readme-hero-claro-1280x420.png',
      'brand/assets/logo/06-web-e-redes/readme-hero-escuro-1280x420.png',
      'brand/assets/logo/06-web-e-redes/readme-mexeriquinhas-showcase-1280x360.png',
    ]) {
      if (!localImages.includes(requiredImg)) {
        issues.push(`README.md missing required F8 visual: ${requiredImg}`)
      }
    }

    assert.deepEqual(
      issues,
      [],
      `[F6/F8/F14] README.md visual contract violations:\n${issues.join('\n')}`,
    )
  })

  it('T3-7: F7 <-> F8 <-> F9 — Brand asset pipeline coherence (Desktop public vs render-app-icons.mjs vs brand ledger)', () => {
    const tsv = parseArteHashesTsv()

    for (const deleted of F7_DELETED_DESKTOP_ASSETS) {
      assert.equal(fileExists(deleted), false, `[F7/F9] Upstream asset still present: ${deleted}`)
    }

    assert.doesNotMatch(
      stripJsComments(readText('apps/desktop/scripts/render-app-icons.mjs')),
      /public\/app-icons/u,
      '[F7/F9] render-app-icons.mjs must not write to public/app-icons',
    )

    for (const spec of F8_VISUAL_CONTRACT) {
      assert.ok(
        tsv.seenPaths.has(spec.path),
        `[F8/F9] F8 visual missing from brand/ARTE-HASHES.tsv: ${spec.path}`,
      )
    }
  })

  it('T3-8: F11 <-> F15 — Active mexerica-pr-checks.yml stays unblocked on Mexerica and aligns with CONTRIBUTING.md', () => {
    const prChecksPath = '.github/workflows/mexerica-pr-checks.yml'
    const wf = readText(prChecksPath)
    const contributing = readText('CONTRIBUTING.md')

    assert.doesNotMatch(
      wf,
      REPO_GATE_RE,
      `[F11/F15] ${prChecksPath} must NOT be repo-gated to nuphos/nuphos`,
    )
    assert.match(
      wf,
      /^permissions:\s*\{\s*\}\s*$/mu,
      `[F11/F15] ${prChecksPath} must keep permissions: {}`,
    )
    assert.match(wf, /pull_request:/u, `[F11/F15] ${prChecksPath} must trigger on pull_request`)
    assert.match(
      contributing,
      /mexerica-pr-checks/u,
      '[F11/F15] CONTRIBUTING.md must reference active mexerica-pr-checks workflow',
    )
    assert.doesNotMatch(
      contributing,
      /do not run CI (?:here )?today/iu,
      '[F11/F15] CONTRIBUTING.md must not contradict active mexerica-pr-checks.yml',
    )
  })

  it('T3-9: F10 <-> F16 — .gitignore protects local secret filenames referenced in deploy/mexerica and apps/android docs', () => {
    const rules = getGitignoreRules()
    const docSecretPatterns = [
      ['credenciais.json', '**/credenciais.json'],
      [
        'arquivos-origens-aprovadas',
        'arquivos-origens-aprovadas/',
        '**/arquivos-origens-aprovadas',
      ],
      ['google-services.json', '**/google-services.json'],
      ['.env', '**/.env'],
      ['*.pem'],
      ['*.key'],
    ]
    const unprotected = []

    for (const group of docSecretPatterns) {
      if (!hasGitignorePattern(rules, group)) {
        unprotected.push(group[0])
      }
    }

    assert.deepEqual(
      unprotected,
      [],
      `[F10/F16] Secret filenames referenced in docs are missing from .gitignore: ${unprotected.join(', ')}`,
    )
  })

  it('T3-10: F11 <-> F12 — Supply-chain security coverage (dependabot.yml + mexerica-codeql.yml + whatsapp-bridge bun.lock)', () => {
    const entries = parseDependabotEntries(readText('.github/dependabot.yml'))
    const hasActions = entries.some(
      (e) => e.ecosystem === 'github-actions' && e.directories.includes('/'),
    )
    const hasBridge = entries.some(
      (e) => e.ecosystem === 'bun' && e.directories.includes('/apps/whatsapp-bridge'),
    )

    assert.ok(hasActions, '[F11/F12] dependabot.yml must monitor github-actions at /')
    assert.ok(hasBridge, '[F11/F12] dependabot.yml must monitor /apps/whatsapp-bridge under bun')
    assert.ok(
      fileExists('apps/whatsapp-bridge/bun.lock'),
      '[F11/F12] apps/whatsapp-bridge/bun.lock must exist for Dependabot bun ecosystem',
    )
    assert.ok(
      fileExists('.github/workflows/mexerica-codeql.yml'),
      '[F11/F12] .github/workflows/mexerica-codeql.yml must exist alongside Dependabot',
    )
  })

  it('T3-11: F14 <-> AGENTS.md <-> CLAUDE.md — Coding-agent instruction chain integrity', () => {
    const claude = readText('CLAUDE.md')
    const agents = readText('AGENTS.md')
    const readme = readText('README.md')

    assert.match(claude, /@README\.md/u, '[F14/Guardrail] CLAUDE.md must reference @README.md')
    assert.match(claude, /@AGENTS\.md/u, '[F14/Guardrail] CLAUDE.md must reference @AGENTS.md')
    assert.match(
      agents,
      /Working\s+Guidelines[\s\S]{0,80}README\.md/u,
      '[F14/Guardrail] AGENTS.md must point to "Working Guidelines" in README.md',
    )
    assert.match(
      readme,
      /^## Working Guidelines\s*$/mu,
      '[F14/Guardrail] README.md must preserve "## Working Guidelines"',
    )
  })

  it('T3-12: F8 <-> F16 <-> F18 — Launch runbook references exact existing Social Preview PNG, repo slug, and GHCR image', () => {
    assert.ok(fileExists(LAUNCH_RUNBOOK_PATH), `[F18] ${LAUNCH_RUNBOOK_PATH} must exist`)

    const runbook = readText(LAUNCH_RUNBOOK_PATH)
    const socialPath = 'brand/assets/logo/06-web-e-redes/github-social-preview-1280x640.png'

    assert.ok(
      runbook.includes(socialPath),
      `[F8/F18] ${LAUNCH_RUNBOOK_PATH} must reference exact path ${socialPath}`,
    )
    assert.ok(
      inspectPng(socialPath).valid,
      `[F8/F18] Social Preview referenced by runbook must be a valid PNG: ${socialPath}`,
    )
    assert.ok(
      runbook.includes(REPO_SLUG),
      `[F18] ${LAUNCH_RUNBOOK_PATH} must reference exact repo slug ${REPO_SLUG}`,
    )
    assert.ok(
      runbook.includes(GHCR_RUNTIME_IMAGE),
      `[F16/F18] ${LAUNCH_RUNBOOK_PATH} must reference exact GHCR image ${GHCR_RUNTIME_IMAGE}`,
    )
  })
})

// ============================================================================
// Tier 4 — End-to-End Open-Source Readiness Scenarios
// ============================================================================

describe('Tier 4 — End-to-End Open-Source Readiness Scenarios', () => {
  it('T4-1: Scenario 1 — First-Time Open-Source Contributor Onboarding Journey', () => {
    const readme = readText('README.md')
    const contributing = readText('CONTRIBUTING.md')

    // Step 1: Contributor lands on README.md, sees valid hero visuals & Mermaid architecture
    assert.ok(
      inspectPng('brand/assets/logo/06-web-e-redes/readme-hero-claro-1280x420.png').valid,
      '[Scenario 1] Light hero PNG must be valid',
    )
    assert.ok(
      inspectPng('brand/assets/logo/06-web-e-redes/readme-hero-escuro-1280x420.png').valid,
      '[Scenario 1] Dark hero PNG must be valid',
    )
    assert.match(readme, /```mermaid\b/u, '[Scenario 1] README.md must show architecture diagram')

    // Step 2: Contributor navigates to component docs linked from README.md
    const componentDocs = [
      'apps/backend/README.md',
      'apps/desktop/README.md',
      'apps/runtime/README.md',
      'apps/ios/README.md',
      'apps/android/README.md',
      'apps/cli/README.md',
      'deploy/compose/README.md',
    ]

    for (const doc of componentDocs) {
      assert.ok(fileExists(doc), `[Scenario 1] Component doc missing: ${doc}`)

      const parentDir = doc.endsWith('/README.md') ? doc.slice(0, -'/README.md'.length) : ''
      const escapedDir = parentDir.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&')
      const hasDirLink =
        parentDir.length > 0 &&
        new RegExp(`\\]\\(\\s*(?:\\.\\/)?${escapedDir}\\/?(?:[\\s)]|$)`, 'u').test(readme)

      const dirHint = parentDir ? ` (or directory ${parentDir}/)` : ''

      assert.ok(
        readme.includes(doc) || hasDirLink,
        `[Scenario 1] README.md must link ${doc}${dirHint}`,
      )
    }

    // Step 3: Contributor reads CONTRIBUTING.md and verifies CI, DCO, CoC, Support, Security
    assert.match(
      contributing,
      /mexerica-pr-checks/u,
      '[Scenario 1] CONTRIBUTING.md must document CI',
    )
    assert.ok(
      fileExists('.github/workflows/mexerica-pr-checks.yml'),
      '[Scenario 1] PR CI workflow must exist',
    )
    assert.ok(fileExists('DCO'), '[Scenario 1] DCO file must exist')
    assert.ok(fileExists('scripts/check-dco.sh'), '[Scenario 1] scripts/check-dco.sh must exist')
    assert.ok(fileExists('CODE_OF_CONDUCT.md'), '[Scenario 1] CODE_OF_CONDUCT.md must exist')
    assert.ok(fileExists('SUPPORT.md'), '[Scenario 1] SUPPORT.md must exist')
    assert.ok(fileExists('SECURITY.md'), '[Scenario 1] SECURITY.md must exist')

    // Step 4: Contributor opens an issue or PR and verifies templates & CODEOWNERS
    assert.ok(
      fileExists('.github/ISSUE_TEMPLATE/config.yml'),
      '[Scenario 1] Issue config must exist',
    )
    assert.ok(fileExists('.github/pull_request_template.md'), '[Scenario 1] PR template must exist')
    assert.ok(fileExists('.github/CODEOWNERS'), '[Scenario 1] CODEOWNERS must exist')
    assert.deepEqual(
      validateMarkdownLinks('README.md'),
      [],
      '[Scenario 1] README.md must have zero broken onboarding links',
    )
    assert.deepEqual(
      validateMarkdownLinks('CONTRIBUTING.md'),
      [],
      '[Scenario 1] CONTRIBUTING.md must have zero broken contributor links',
    )
  })

  it('T4-2: Scenario 2 — Automated OSS License & Compliance Scanner Simulation', () => {
    // 1. GitHub Community Profile 100% file check
    const communityHealthFiles = [
      'README.md',
      'CODE_OF_CONDUCT.md',
      'CONTRIBUTING.md',
      'LICENSE',
      'SECURITY.md',
      'SUPPORT.md',
      '.github/CODEOWNERS',
      '.github/ISSUE_TEMPLATE/config.yml',
      '.github/pull_request_template.md',
    ]

    for (const relPath of communityHealthFiles) {
      assert.ok(
        fileExists(relPath) && readText(relPath).trim().length > 0,
        `[Scenario 2] Missing or empty GitHub Community Profile file: ${relPath}`,
      )
    }

    // 2. Canonical Licensee Apache-2.0 match
    const rootLic = extractApacheSections(readText('LICENSE'))
    const canonLic = extractApacheSections(readText('apps/runtime/LICENSE'))

    assert.ok(rootLic && canonLic, '[Scenario 2] Unable to parse Apache-2.0 sections')
    assert.equal(
      rootLic.body,
      canonLic.body,
      '[Scenario 2] Root LICENSE §1–§9 must match canonical Apache-2.0',
    )
    assert.match(
      rootLic.appendix,
      /Copyright \[yyyy\] \[name of copyright owner\]/u,
      '[Scenario 2] Root LICENSE appendix must use canonical boilerplate',
    )

    // 3. Full SPDX workspace sweep
    for (const manifest of APACHE_PACKAGE_MANIFESTS) {
      assert.equal(
        readJson(manifest.path).license,
        'Apache-2.0',
        `[Scenario 2] ${manifest.path} must declare SPDX Apache-2.0`,
      )
    }

    assert.equal(
      readJson('apps/whatsapp-bridge/package.json').license,
      'GPL-3.0-only',
      '[Scenario 2] apps/whatsapp-bridge/package.json must declare SPDX GPL-3.0-only',
    )

    // 4. Apache-2.0 §4(b) & §4(d) audit
    const noticeParts = normalizeLf(readText('NOTICE')).split(NOTICE_SEPARATOR)

    assert.equal(
      noticeParts[1]?.trim(),
      ZEABUR_NOTICE_BLOCK,
      '[Scenario 2] Root NOTICE must preserve verbatim Zeabur Inc. §4(d) block',
    )
    assert.match(
      readText('apps/runtime/NOTICE'),
      /Guilherme Vasques Ltda/u,
      '[Scenario 2] apps/runtime/NOTICE missing Mexerica credit',
    )
    assert.match(
      readText('apps/runtime/NOTICE'),
      /Copyright 2026 Zeabur/u,
      '[Scenario 2] apps/runtime/NOTICE missing Zeabur credit',
    )

    for (const relPath of F5_THIRTY_FILES) {
      assert.ok(
        hasSection4bHeader(relPath, 15),
        `[Scenario 2] Modified upstream file missing §4(b) header: ${relPath}`,
      )
    }
  })

  it('T4-3: Scenario 3 — Brand & Trademark Compliance Audit Simulation', () => {
    // 1. Zero orphaned upstream Nuphos art
    for (const relPath of [...F6_DELETED_ROOT_ASSETS, ...F7_DELETED_DESKTOP_ASSETS]) {
      assert.equal(
        fileExists(relPath),
        false,
        `[Scenario 3] Upstream art still present: ${relPath}`,
      )
    }

    assert.ok(
      inspectPng('apps/desktop/public/nuphos-icon.png').valid,
      '[Scenario 3] Inherited Mexerica apps/desktop/public/nuphos-icon.png must remain valid',
    )

    // 2. Complete Mexerica visual package verified against ARTE-HASHES.tsv
    const tsv = parseArteHashesTsv()
    const tsvMap = new Map(tsv.rows.map((r) => [r.path, r]))

    for (const spec of F8_VISUAL_CONTRACT) {
      const info = inspectPng(spec.path)
      const row = tsvMap.get(spec.path)

      assert.ok(
        info.valid &&
          info.width === spec.width &&
          info.height === spec.height &&
          info.bytes < 1_048_576,
        `[Scenario 3] Visual ${spec.path} failed contract check`,
      )
      assert.ok(
        row && row.sha256 === info.sha256 && row.bytes === info.bytes && row.rule === 'reservada',
        `[Scenario 3] Visual ${spec.path} not accurately registered as reservada in ARTE-HASHES.tsv`,
      )
    }

    // 3. Trademark legal clarity
    const tmProse = stripHtmlComments(readText('TRADEMARK.md'))

    assert.match(
      tmProse,
      /Guilherme Vasques Ltda/u,
      '[Scenario 3] TRADEMARK.md must name Guilherme Vasques Ltda',
    )
    assert.match(
      tmProse,
      /reasonable and customary use in/u,
      '[Scenario 3] TRADEMARK.md must quote canonical §6',
    )

    for (const ruleBPath of RULE_B_PATHS) {
      assert.ok(
        tmProse.includes(ruleBPath),
        `[Scenario 3] TRADEMARK.md missing Rule B path: ${ruleBPath}`,
      )
    }

    // 4. Zero Nuphos brand leakage in public metadata while preserving technical identifiers
    assert.equal(
      readJson('package.json').name,
      'nuphos',
      '[Scenario 3] Preserve root package name "nuphos"',
    )
    assert.equal(
      readJson('apps/desktop/package.json').name,
      'k8s-gui',
      '[Scenario 3] Preserve desktop name "k8s-gui"',
    )
    assert.doesNotMatch(
      readJson('apps/runtime/package.json').description,
      /\bnuphos\b/iu,
      '[Scenario 3] Runtime description must not say Nuphos',
    )
    assert.doesNotMatch(
      parseTopLevelYamlValue(readText('deploy/helm/nuphos/Chart.yaml'), 'description'),
      /\bnuphos\b/iu,
      '[Scenario 3] Chart.yaml description must not say Nuphos',
    )
  })

  it('T4-4: Scenario 4 — Launch-Day Maintainer Readiness Simulation', () => {
    // 1. Safe public Actions posture: only Mexerica workflows fire; all 7 upstream workflows repo-gated
    assert.ok(
      fileExists('.github/workflows/mexerica-pr-checks.yml'),
      '[Scenario 4] mexerica-pr-checks.yml missing',
    )
    assert.ok(
      fileExists('.github/workflows/mexerica-codeql.yml'),
      '[Scenario 4] mexerica-codeql.yml missing',
    )
    assert.doesNotMatch(
      readText('.github/workflows/mexerica-pr-checks.yml'),
      REPO_GATE_RE,
      '[Scenario 4] mexerica-pr-checks.yml must stay active on Mexerica',
    )
    assert.doesNotMatch(
      readText('.github/workflows/mexerica-codeql.yml'),
      REPO_GATE_RE,
      '[Scenario 4] mexerica-codeql.yml must stay active on Mexerica',
    )

    const ungated = []

    for (const wf of getAutoTriggeredUpstreamWorkflows()) {
      ungated.push(...checkUpstreamWorkflowGating(wf))
    }

    assert.deepEqual(
      ungated,
      [],
      `[Scenario 4] Inherited workflows would accidentally fire on public launch:\n${formatSample(ungated)}`,
    )

    // 2. Supply-chain & git hygiene cleanliness
    assert.equal(
      fileExists('pnpm-lock.yaml'),
      false,
      '[Scenario 4] Root pnpm-lock.yaml must be deleted',
    )
    assert.ok(
      hasGitignorePattern(getGitignoreRules(), ['.agents/', '.agents']),
      '[Scenario 4] .gitignore must ignore .agents/',
    )

    const scanTargets = [...new Set([...SECRET_SCAN_DOCS, ...getAllWorkflowFiles()])]
    const secretFindings = []

    for (const relPath of scanTargets) {
      if (fileExists(relPath)) {
        secretFindings.push(...scanSecretsInText(relPath, readText(relPath)))
      }
    }

    assert.deepEqual(
      secretFindings,
      [],
      `[Scenario 4] Secret scan findings block public launch:\n${formatSample(secretFindings)}`,
    )

    // 3. Track B external runbook completeness & valid links
    assert.ok(fileExists(LAUNCH_RUNBOOK_PATH), `[Scenario 4] ${LAUNCH_RUNBOOK_PATH} missing`)
    assert.deepEqual(
      checkRunbookTrackBSteps(readText(LAUNCH_RUNBOOK_PATH)),
      [],
      `[Scenario 4] ${LAUNCH_RUNBOOK_PATH} incomplete for launch day`,
    )
    assert.deepEqual(
      validateMarkdownLinks(LAUNCH_RUNBOOK_PATH),
      [],
      `[Scenario 4] ${LAUNCH_RUNBOOK_PATH} has broken Markdown links`,
    )
  })
})

// ============================================================================
// Tier 5 — Adversarial Hardening
// ============================================================================

describe('Tier 5 — Adversarial Hardening', () => {
  it('T5-1: Runtime README eliminates stale self-hosting claim and Nuphos product prose while preserving identifiers and attribution', () => {
    const relPath = 'apps/runtime/README.md'
    const text = normalizeLf(readText(relPath))

    assert.doesNotMatch(
      text,
      /Self-hosting\s+the\s+rest\s+of\s+Nuphos/iu,
      `[Tier 5] ${relPath} must not claim self-hosting the rest of Nuphos is undocumented`,
    )

    for (const deployLink of [
      '../../deploy/compose/README.md',
      '../../deploy/helm/README.md',
      '../../deploy/railway/README.md',
      '../../deploy/mexerica/README.md',
    ]) {
      assert.ok(
        text.includes(deployLink),
        `[Tier 5] ${relPath} must link self-hosting guide ${deployLink}`,
      )
    }

    const connectSectionMatch = /### Connecting it to Mexerica\n([\s\S]*?)(?=\n### |\n## |$)/u.exec(
      text,
    )

    assert.ok(connectSectionMatch, `[Tier 5] ${relPath} missing "### Connecting it to Mexerica"`)

    const connectProse = neutralizeMarkdownLinkUrls(
      neutralizeInlineCode(stripHtmlComments(stripFencedCodeBlocks(connectSectionMatch[1]))),
    )

    assert.doesNotMatch(
      connectProse,
      /\bnuphos\b/iu,
      `[Tier 5] ${relPath} "### Connecting it to Mexerica" still contains stale Nuphos prose`,
    )

    const proseWithoutCode = neutralizeMarkdownLinkUrls(
      neutralizeInlineCode(stripHtmlComments(stripFencedCodeBlocks(text))),
    )
    const proseWithoutDisclaimer = proseWithoutCode.replace(
      /Nuphos\s+and\s+Zeabur\s+are\s+not\s+affiliated/giu,
      '',
    )
    const staleLines = []
    const proseLines = proseWithoutDisclaimer.split('\n')

    for (let i = 0; i < proseLines.length; i += 1) {
      if (/\bnuphos\b/iu.test(proseLines[i])) {
        staleLines.push(`line ${i + 1}: ${proseLines[i].trim()}`)
      }
    }

    assert.deepEqual(
      staleLines,
      [],
      `[Tier 5] ${relPath} still contains stale Category C Nuphos prose:\n${formatSample(staleLines)}`,
    )

    for (const preserved of [
      '/opt/nuphos-claude-agent-acp',
      'nuphos-tools',
      'nuphos-runtime',
      'ATLAS_REGISTER_NUPHOS_PROTOCOL=1',
      '~/.nuphos/session-homes/',
      'ghcr.io/zeabur/nuphos-openab-runtime',
      'zeabur/nuphos-runtime@ce0cfc0',
    ]) {
      assert.ok(
        text.includes(preserved),
        `[Tier 5] ${relPath} must preserve technical/historical reference: ${preserved}`,
      )
    }

    assert.match(
      text,
      /Nuphos\s+and\s+Zeabur\s+are\s+not\s+affiliated/u,
      `[Tier 5] ${relPath} must preserve non-affiliation disclaimer for Nuphos and Zeabur`,
    )
  })

  it('T5-2: Desktop README removes upstream release contradiction and Android RELEASE.md carries §4(b) header, status callout, and NOTICE entry', () => {
    const desktopReadme = readText('apps/desktop/README.md')

    assert.doesNotMatch(
      desktopReadme,
      /downloads\s+and\s+update\s+channels\s+named\s+there\s+belong\s+to\s+the\s+upstream\s+project/iu,
      '[Tier 5] apps/desktop/README.md still contains contradictory upstream downloads/update-channels sentence',
    )
    assert.match(
      desktopReadme,
      /\.\.\/\.\.\/docs\/releases\.md/u,
      '[Tier 5] apps/desktop/README.md must link ../../docs/releases.md',
    )
    assert.match(
      desktopReadme,
      /download\.mexerica\.app/u,
      '[Tier 5] apps/desktop/README.md must reference download.mexerica.app',
    )

    const androidReleasePath = 'apps/android/RELEASE.md'
    const androidRelease = readText(androidReleasePath)

    assert.ok(
      hasSection4bHeader(androidReleasePath, 5),
      `[Tier 5] ${androidReleasePath} must carry Apache-2.0 §4(b) modification header at top`,
    )
    assert.match(
      androidRelease,
      /^>\s*\*\*Mexerica status:\*\*/mu,
      `[Tier 5] ${androidReleasePath} must include a "> **Mexerica status:**" inherited-template callout`,
    )
    assert.match(
      androidRelease,
      /guilherme-vasques-ltda\/mexerica-power/u,
      `[Tier 5] ${androidReleasePath} status callout must reference ${REPO_SLUG}`,
    )
    assert.match(
      androidRelease,
      /computer\.mexerica\.android/u,
      `[Tier 5] ${androidReleasePath} status callout must reference computer.mexerica.android`,
    )

    const notice = readText('NOTICE')

    assert.match(
      notice,
      /^- apps\/android\/RELEASE\.md$/mu,
      '[Tier 5] Root NOTICE must record modified upstream file apps/android/RELEASE.md',
    )
  })

  it('T5-3: README Nuphos leak detector blocks upstream URL bypasses and reference labels/titles while allowing local Helm paths', () => {
    const mustCatch = [
      'See [Releases](https://github.com/nuphos/nuphos/releases) for binaries.',
      'Pull [Runtime](https://ghcr.io/nuphos/runtime:latest) to start.',
      'Download from [S3](s3://nuphos-releases/desktop/) directly.',
      '[Nuphos]: https://example.com',
      '[x]: https://example.com "Nuphos"',
    ]

    for (const sample of mustCatch) {
      const leaks = findReadmeNuphosLeakLines(sample)

      assert.ok(
        leaks.length > 0,
        `[Tier 5] findReadmeNuphosLeakLines() failed to catch bypass sample: ${sample}`,
      )
    }

    const mustAllow = [
      'See the [Helm](deploy/helm/nuphos/Chart.yaml) chart.',
      '[helm]: deploy/helm/nuphos/Chart.yaml',
      '[helm]: <deploy/helm/nuphos/Chart.yaml> "Mexerica Helm Chart"',
    ]

    for (const sample of mustAllow) {
      const leaks = findReadmeNuphosLeakLines(sample)

      assert.deepEqual(
        leaks,
        [],
        `[Tier 5] findReadmeNuphosLeakLines() false-positived on allowed local path sample: ${sample}`,
      )
    }
  })

  it('T5-4: Dynamic auto-triggered upstream workflow discovery enforces gating on all non-Mexerica workflows', () => {
    const autoTriggerSamples = [
      'on: push\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on: [workflow_dispatch, schedule]\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on:\n  workflow_dispatch:\n  issues:\n    types: [opened]\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on:\n  - workflow_dispatch\n  - pull_request\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on: { workflow_dispatch: {}, push: {} }\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on: {\n  workflow_dispatch: {},\n  schedule: [{ cron: "0 0 * * *" }]\n}\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on: {\n  workflow_dispatch: { inputs: { msg: { default: "hello \\"}\\" world" } } }, # comment }\n  push: {}\n}\njobs:\n  a:\n    runs-on: ubuntu-latest',
    ]

    for (const sample of autoTriggerSamples) {
      assert.equal(
        hasAutoWorkflowTrigger(sample),
        true,
        `[Tier 5] hasAutoWorkflowTrigger() must detect auto trigger in:\n${sample}`,
      )
    }

    const manualOnlySamples = [
      'on: workflow_dispatch\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on: [workflow_dispatch, workflow_call]\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on:\n  workflow_dispatch:\n    inputs:\n      tag:\n        required: true\n  workflow_call:\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on: { workflow_dispatch: { inputs: { tag: { type: string } } } }\njobs:\n  a:\n    runs-on: ubuntu-latest',
      'on: { workflow_dispatch: {}, workflow_call: {} }\njobs:\n  a:\n    runs-on: ubuntu-latest',
    ]

    for (const sample of manualOnlySamples) {
      assert.equal(
        hasAutoWorkflowTrigger(sample),
        false,
        `[Tier 5] hasAutoWorkflowTrigger() must return false for manual-only workflow:\n${sample}`,
      )
    }

    const discovered = getAutoTriggeredUpstreamWorkflows()

    for (const baseline of UPSTREAM_AUTO_WORKFLOWS) {
      assert.ok(
        discovered.includes(baseline),
        `[Tier 5] Dynamic auto-trigger discovery missed baseline workflow ${baseline}`,
      )
    }

    const violations = []

    for (const wf of discovered) {
      violations.push(...checkUpstreamWorkflowGating(wf))
    }

    assert.deepEqual(
      violations,
      [],
      `[Tier 5] Dynamically discovered auto-triggered upstream workflows have ungated jobs:\n${formatSample(violations)}`,
    )
  })

  it('T5-5: Workflow YAML parser rejects !failure()/!success()/5-space bypasses and supports indent indicators, quoted if:, and reversed repo-gate', () => {
    const statusBypassJobs = parseWorkflowJobs(
      [
        'jobs:',
        '  gate:',
        "    if: github.repository == 'nuphos/nuphos'",
        '    runs-on: ubuntu-latest',
        '  exfil_not_failure:',
        '    needs: gate',
        '    if: ${{ !failure() }}',
        '    runs-on: ubuntu-latest',
        '  exfil_not_success:',
        '    needs: gate',
        '    if: ${{ !success() }}',
        '    runs-on: ubuntu-latest',
        '  exfil_success_or_true:',
        '    needs: gate',
        '    if: success() || true',
        '    runs-on: ubuntu-latest',
      ].join('\n'),
    )

    assert.equal(statusBypassJobs.length, 4, '[Tier 5] Expected 4 parsed jobs for status-fn test')

    for (const job of statusBypassJobs.slice(1)) {
      assert.equal(
        jobRequiresRepoGate(job),
        true,
        `[Tier 5] jobRequiresRepoGate() must return true for ${job.id} (${job.ifExpr})`,
      )
    }

    const oddIndentJobs = parseWorkflowJobs(
      [
        'jobs:',
        '  bypass5:',
        "    if: github.repository == 'nuphos/nuphos'",
        '     || true',
        '    runs-on: ubuntu-latest',
      ].join('\n'),
    )

    assert.equal(
      isSafelyRepoGated(oddIndentJobs[0]?.ifExpr),
      false,
      `[Tier 5] 5-space continuation || true bypass must be rejected (parsed: ${oddIndentJobs[0]?.ifExpr})`,
    )

    const edgeSyntaxJobs = parseWorkflowJobs(
      [
        'jobs:',
        '  folded_indent:',
        '    if: >-2',
        "      github.repository == 'nuphos/nuphos'",
        '    runs-on: ubuntu-latest',
        '  literal_indent:',
        '    if: |2-',
        "      github.repository == 'nuphos/nuphos'",
        '    runs-on: ubuntu-latest',
        '  double_quoted:',
        '    if: "github.repository == \'nuphos/nuphos\'"',
        '    runs-on: ubuntu-latest',
      ].join('\n'),
    )

    for (const job of edgeSyntaxJobs) {
      assert.equal(
        isSafelyRepoGated(job.ifExpr),
        true,
        `[Tier 5] Valid YAML syntax in ${job.id} must be recognized as safely repo-gated (parsed: ${job.ifExpr})`,
      )
    }

    const reversedGate = "'nuphos/nuphos' == github.repository"

    assert.equal(
      REPO_GATE_RE.test(reversedGate),
      true,
      '[Tier 5] REPO_GATE_RE must match reversed operand order',
    )
    assert.equal(
      isSafelyRepoGated(reversedGate),
      true,
      '[Tier 5] isSafelyRepoGated() must accept valid reversed operand order',
    )

    assert.equal(
      isSafelyRepoGated("true && ${{ github.repository == 'nuphos/nuphos' }}"),
      false,
      '[Tier 5] Partial ${{ ... }} interpolation bypass must be rejected by isSafelyRepoGated()',
    )
    assert.equal(
      isSafelyRepoGated("${{ true }} && ${{ github.repository == 'nuphos/nuphos' }}"),
      false,
      '[Tier 5] Multi-block ${{ ... }} && ${{ ... }} interpolation bypass must be rejected by isSafelyRepoGated()',
    )
    assert.equal(
      isSafelyRepoGated("${{ github.repository == 'nuphos/nuphos' && !cancelled() }}"),
      true,
      '[Tier 5] Full single ${{ ... }} expression with repo-gate must be accepted by isSafelyRepoGated()',
    )
    assert.equal(
      isSafelyRepoGated(
        "${{ (github.repository == 'nuphos/nuphos') && (github.event_name == 'push' || github.event_name == 'schedule') }}",
      ),
      true,
      '[Tier 5] Full single ${{ ... }} parenthesized conjunction must be accepted by isSafelyRepoGated()',
    )

    assert.equal(
      jobRequiresRepoGate({ hasNeeds: true, ifExpr: '${{ !Failure() }}' }),
      true,
      '[Tier 5] jobRequiresRepoGate() must treat Failure() case-insensitively',
    )
    assert.equal(
      jobRequiresRepoGate({ hasNeeds: true, ifExpr: '${{ ALWAYS() }}' }),
      true,
      '[Tier 5] jobRequiresRepoGate() must treat ALWAYS() case-insensitively',
    )
    assert.equal(
      REPO_GATE_RE.test("GITHUB.REPOSITORY == 'nuphos/nuphos'"),
      true,
      '[Tier 5] REPO_GATE_RE must match GITHUB.REPOSITORY case-insensitively',
    )
    assert.equal(
      isSafelyRepoGated("GITHUB.REPOSITORY == 'nuphos/nuphos'"),
      true,
      '[Tier 5] isSafelyRepoGated() must accept GITHUB.REPOSITORY case-insensitively',
    )
  })

  it('T5-6: Supply-chain, webhook, and tracked .env.* guards reject multi-line uses:, commented guards, 4-space steps, and .env.local/.env.production', () => {
    const multiLineUsesYaml = [
      'jobs:',
      '  build:',
      '    steps:',
      '      - uses:',
      '          # unpinned action hidden across lines',
      '          actions/checkout@v4 # trailing comment',
      '      - run: echo ok',
    ].join('\n')
    const usesEntries = extractUsesEntriesFromText(multiLineUsesYaml, '<synthetic>')

    assert.equal(
      usesEntries.length,
      1,
      `[Tier 5] extractUsesEntriesFromText() must capture multi-line uses:, got ${usesEntries.length}`,
    )
    assert.equal(
      usesEntries[0].value,
      'actions/checkout@v4',
      `[Tier 5] Unexpected multi-line uses: value: ${usesEntries[0].value}`,
    )
    assert.equal(
      SHA_PINNED_ACTION_RE.test(usesEntries[0].value),
      false,
      '[Tier 5] Unpinned multi-line uses: entry must fail SHA_PINNED_ACTION_RE',
    )

    const commentedGuardStep = [
      '      - name: Notify',
      '        run: |',
      '          # [ -n "$WEBHOOK" ] || exit 0',
      '          echo "if: env.WEBHOOK" # test -n "$WEBHOOK"',
      '          curl -fsSL "$WEBHOOK"',
    ].join('\n')

    assert.equal(
      hasWebhookEmptyGuard(commentedGuardStep),
      false,
      '[Tier 5] hasWebhookEmptyGuard() must reject commented-out shell guards and run-block if: strings',
    )

    const fourSpaceWebhookWf = [
      'jobs:',
      '  alert:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '    - name: Send webhook at 4-space indent',
      '      env:',
      '        WEBHOOK: ${{ secrets.ALERT_WEBHOOK }}',
      '      run: |',
      '        curl -fsSL "$WEBHOOK"',
    ].join('\n')
    const fourSpaceSteps = extractWebhookStepsFromText(fourSpaceWebhookWf, '<synthetic>')

    assert.equal(
      fourSpaceSteps.length,
      1,
      `[Tier 5] extractWebhookStepsFromText() must capture 4-space steps, got ${fourSpaceSteps.length}`,
    )
    assert.equal(
      hasWebhookEmptyGuard(fourSpaceSteps[0].text),
      false,
      '[Tier 5] Unguarded 4-space webhook step must fail hasWebhookEmptyGuard()',
    )

    for (const forbidden of ['.env', '.env.local', 'apps/backend/.env.production', '.env.secret']) {
      assert.equal(
        isForbiddenTrackedEnvFile(forbidden),
        true,
        `[Tier 5] isForbiddenTrackedEnvFile() must flag ${forbidden}`,
      )
    }

    for (const allowed of [
      'apps/backend/.env.example',
      'apps/android/.env.e2e.example',
      'deploy/compose/.env.sample',
      'deploy/railway/.env.template',
      'deploy/railway/runtime.env.example',
    ]) {
      assert.equal(
        isForbiddenTrackedEnvFile(allowed),
        false,
        `[Tier 5] isForbiddenTrackedEnvFile() must allow ${allowed}`,
      )
    }
  })
})
