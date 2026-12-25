import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'

import { enginePackage, engineVersion } from '../../../electron/main/mexerica/engine/inventory.ts'

const licenses = {
  '@anthropic-ai/sdk': ['LICENSE'],
  '@earendil-works/pi-schema': ['THIRD_PARTY_NOTICES/typebox-LICENSE'],
  openai: ['LICENSE', 'src/_vendor/partial-json-parser/LICENSE'],
  'partial-json': ['LICENSE'],
  standardwebhooks: ['LICENSE', 'dist/THIRD_PARTY_LICENSES'],
}
const vite = createRequire(import.meta.url).resolve('vite/package.json')
export const buildTools = createRequire(vite)

export function checked(bytes, expected) {
  const digest = createHash('sha256').update(bytes).digest('hex')

  if (digest !== expected) throw new Error(`Unexpected engine SHA-256: ${digest}`)

  return bytes
}

async function download(url, hash) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) })

  if (!response.ok) throw new Error(`Could not fetch engine source ${url}: HTTP ${response.status}`)

  return checked(Buffer.from(await response.arrayBuffer()), hash)
}

// Kept in the repository: cold builds failed when raw.githubusercontent.com answered with an error.
// The version in the name stops an upgrade until its license is added. Git on Windows may add CR.
export async function license(repo, version, name, hash) {
  const file = `licenses/${path.basename(repo)}-${version}-${name}`
  let text

  try {
    text = await readFile(new URL(file, import.meta.url), 'utf8')
  } catch (cause) {
    const source = `https://raw.githubusercontent.com/${repo}/v${version}/${name}`

    throw new Error(`Could not read engine/${file}. Add it from ${source}`, { cause })
  }

  return checked(Buffer.from(text.replaceAll('\r\n', '\n')), hash)
}

// Extract only known inputs from a digest-verified npm archive, without installing packages.
export function sourceFile(entry, notices, name) {
  if (!entry.startsWith('package/')) return false
  const file = entry.slice(8)

  if (!file || file.split('/').some((part) => !part || part === '..' || part === '.')) return false
  if (/[\\:*?[\]]/u.test(file)) return false
  if (notices.includes(file)) return true
  if (name === '@anthropic-ai/sdk' && file.startsWith('_vendor/partial-json-parser/')) return false
  if (/^(?:internal\/qs|_vendor\/zod-to-json-schema|src)\//u.test(file)) return false

  return /\.(?:m?js|cjs|json)$/u.test(file)
}

async function unpack(root, name, { version, sha256 }) {
  const file = `${path.basename(name)}-${version}.tgz`
  const input = await download(`https://registry.npmjs.org/${name}/-/${file}`, sha256)
  const notices = licenses[name] ?? []
  const tar =
    process.platform === 'win32'
      ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
      : 'tar'
  const entries = execFileSync(tar, ['-tzf', '-'], { input, encoding: 'utf8' })
    .split(/\r?\n/u)
    .filter((entry) => sourceFile(entry, notices, name))
  const cwd = path.join(root, 'node_modules', name)

  if (!entries.includes('package/package.json')) throw new Error('Incomplete engine input')
  await mkdir(cwd, { recursive: true })
  // Long lists of SDK files exceed the Windows command line limit.
  const list = path.join(root, file + '.list')
  await writeFile(list, entries.join('\n') + '\n', { flag: 'wx' })
  execFileSync(tar, ['-xzf', '-', '--strip-components', '1', '-T', list], { cwd, input })
  if (name === '@anthropic-ai/sdk') {
    // Use Pi's pinned MIT parser instead of the SDK's vendored implementation.
    const dir = path.join(cwd, '_vendor/partial-json-parser')

    await mkdir(dir, { recursive: true })
    await writeFile(
      path.join(dir, 'parser.mjs'),
      "export { parse as partialParse } from 'partial-json'\n",
      { flag: 'wx' },
    )
  }
  if (name === 'openai' || name === '@anthropic-ai/sdk')
    await copyFile(
      new URL('./query.mjs', import.meta.url),
      path.join(cwd, 'internal/utils/query.mjs'),
    )

  const text = [`${name} ${version}`]
  for (const notice of notices) text.push(await readFile(path.join(cwd, notice), 'utf8'))

  return text.join('\n')
}

export async function collectSources(root) {
  const pi = await license(
    'earendil-works/pi',
    engineVersion,
    'LICENSE',
    enginePackage.piLicenseSha256,
  )
  const roll = buildTools.resolve('rolldown/package.json')
  const { version, creditsSha256 } = enginePackage.rolldown

  if (buildTools('rolldown/package.json').version !== version)
    throw new Error('Review the engine helper licenses before changing Rolldown versions')
  const credits = await license('rolldown/rolldown', version, 'THIRD-PARTY-LICENSE', creditsSha256)
  const text = [
    'Mexerica Engine third-party notices',
    'Rolldown module helpers',
    await readFile(path.join(path.dirname(roll), 'LICENSE'), 'utf8'),
    credits.toString(),
    'The Pi packages below share this license.',
    pi.toString(),
    'The bundled OpenAI and Anthropic SDKs use a query formatter modified by Guilherme Vasques Ltda for Mexerica.',
    'Guilherme Vasques Ltda replaced the Anthropic SDK partial JSON parser with partial-json.',
  ]

  for (const [name, spec] of Object.entries(enginePackage.sources))
    text.push(await unpack(root, name, spec))

  return Buffer.from(text.join('\n\n') + '\n')
}
