import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { verifyBrandContracts } from './visible-brand-contracts.mjs'
import { revisions, snapshot } from './visible-brand-git.mjs'
import { extractJson, extractMarkup } from './visible-brand-markup.mjs'
import { extractNative } from './visible-brand-native.mjs'
import {
  assetFinding,
  baselinePath,
  classifyCandidate,
  classifyPath,
  locate,
} from './visible-brand-policy.mjs'
import { compareFindings, validateBaseline } from './visible-brand-ratchet.mjs'
import { moduleTarget, tsReader } from './visible-brand-ts-values.mjs'
import { extractTypeScript } from './visible-brand-ts.mjs'

const policyRoot = fileURLToPath(new URL('../..', import.meta.url))
const interesting =
  // eslint-disable-next-line sonarjs/regex-complexity -- This is a union of source hints, not policy.
  /nuphos|['"`]nup['"`]|%[a-f\d]{2}|&#|&(?:period|sol|commat);|\\[ux]|app-icons\/[a-f]\d?\.png|(?:download-app-store|download-macos|follow-x|join-discord)\.svg|get-it-on-google-play\.png/i
const imported = /\bfrom\s*['"]([^'"]+)['"]/g
const isAsset = (kind) => kind === 'verified-asset' || kind === 'retired-asset'

function textSources(files) {
  const sources = new Map()

  for (const [path, { bytes }] of files) {
    const kind = classifyPath(path)

    if (!kind || isAsset(kind) || !bytes) continue
    if (bytes.includes(0)) throw new Error(`Binary data in presentation source ${path}`)
    sources.set(path, bytes.toString('utf8'))
  }

  return sources
}

function tsCandidates(source, path, state) {
  if (interesting.test(source))
    return extractTypeScript(source, path, state.reader, state.active, interesting)
  const relatedSource = [...source.matchAll(imported)].some(([, specifier]) => {
    const target = moduleTarget(path, specifier, state.sources)

    return target && interesting.test(state.sources.get(target))
  })

  if (relatedSource) {
    return extractTypeScript(source, path, state.reader, state.active, interesting)
  }

  return []
}

function extract(kind, path, source, state) {
  if (kind === 'typescript') return tsCandidates(source, path, state)
  if (kind === 'xml')
    return extractMarkup(source, path, { xml: true, android: state.active.android })
  if (!interesting.test(source)) return []
  if (kind === 'android-code' || kind === 'ios-code')
    return extractNative(source, path, kind === 'ios-code')
  if (kind === 'json' || kind === 'locale') {
    return extractJson(source, path, {
      locale: kind === 'locale',
      signIn: state.active.signIn,
      translation: state.active.renderer && state.active.electron,
    })
  }

  return extractMarkup(source, path)
}

export function scan(files) {
  const sources = textSources(files)
  const { active, findings } = verifyBrandContracts(sources)
  const state = { sources, active, reader: tsReader(sources, active) }

  for (const [path, { bytes, unsupported }] of files) {
    const kind = classifyPath(path)

    if (!kind) continue
    if (isAsset(kind)) {
      const finding = assetFinding(path, kind, bytes)

      if (finding) findings.push(finding)
      continue
    }
    if (unsupported) throw new Error(`Unsupported Git file mode in presentation source ${path}`)
    const source = sources.get(path)

    if (source === undefined) continue
    for (const candidate of extract(kind, path, source, state)) {
      const finding = classifyCandidate({ backend: path.startsWith('apps/backend/'), ...candidate })

      if (finding)
        findings.push({
          ...finding,
          path,
          context: candidate.context,
          ...locate(source, candidate.offset),
        })
    }
  }

  return findings.sort(
    (a, b) =>
      a.path.localeCompare(b.path, 'en') ||
      a.line - b.line ||
      a.column - b.column ||
      a.rule.localeCompare(b.rule),
  )
}

const guidance = {
  VB001: 'Use Mexerica in visible product copy',
  VB002: 'Use the configured Mexerica destination',
  VB003: 'Use current Mexerica artwork and preserve verified compatibility assets',
  VB004: 'Use the Mexerica brand in outgoing copy and preserve technical IDs',
  VB005:
    'Restore the verified branding transformation or update its trusted contract with coverage',
}
const escape = (value) =>
  value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
const property = (value) => escape(value).replaceAll(':', '%3A').replaceAll(',', '%2C')

function annotate(path, line, column, message) {
  console.error(`::error file=${property(path)},line=${line},col=${column}::${escape(message)}`)
}

function report({ violations, unauthorized, stale }) {
  for (const { path, line, column, rule } of violations) {
    annotate(path, line, column, `${rule} ${guidance[rule]}`)
  }
  for (const { rule, path, issue } of unauthorized) {
    annotate(baselinePath, 1, 1, `${rule} Unauthorized baseline change for ${path} (${issue})`)
  }
  for (const { rule, path, issue, actual } of stale) {
    const action = actual ? `Reduce count to ${actual}` : 'Remove this entry'

    annotate(baselinePath, 1, 1, `${rule} Stale baseline for ${path} (${issue}). ${action}`)
  }
  console.log(`Unreviewed visible findings: ${violations.length}`)
  console.log(`Invalid baseline entries: ${unauthorized.length}`)
  console.log(`Stale baseline entries: ${stale.length}`)

  return violations.length || unauthorized.length || stale.length ? 1 : 0
}

function readBaseline(files) {
  const bytes = files.get(baselinePath)?.bytes

  if (!bytes) throw new Error(`Missing or unreadable ${baselinePath}`)

  return validateBaseline(bytes.toString('utf8'))
}

function diff(repo, base, head, trusted) {
  const [mergeBase, headCommit] = revisions(repo, base, head)
  const cache = new Map()
  const headFiles = snapshot(repo, headCommit, cache)
  const proposed = readBaseline(headFiles)
  const baseFiles = mergeBase === headCommit ? headFiles : snapshot(repo, mergeBase, cache)
  const headFindings = scan(headFiles)

  for (const path of baseFiles.keys()) {
    if (classifyPath(path) === 'verified-asset' && !headFiles.has(path)) {
      headFindings.push(assetFinding(path, 'verified-asset', null))
    }
  }
  const baseFindings = baseFiles === headFiles ? headFindings : scan(baseFiles)

  return report(compareFindings(baseFindings, headFindings, trusted, proposed))
}

function main(args) {
  let repo = policyRoot

  if (args[0] === '--repo' && args[1]) {
    repo = resolve(args[1])
    args = args.slice(2)
  }
  if (args[0] === '--diff' && args.length === 3) {
    const trusted = validateBaseline(readFileSync(resolve(policyRoot, baselinePath), 'utf8'))

    return diff(repo, args[1], args[2], trusted)
  }
  const inventory =
    args[0] === '--inventory' && (args.length === 1 || (args.length === 2 && args[1] === '--json'))
  const check = args[0] === '--check' && args.length === 1

  if (!inventory && !check)
    throw new Error(
      'Usage: visible-brand.mjs [--repo path] (--check | --inventory [--json] | --diff base head)',
    )
  const files = snapshot(repo)
  const findings = scan(files)

  if (inventory) {
    if (args[1] === '--json') console.log(JSON.stringify(findings, null, 2))
    else
      for (const { rule, path, line, column, context } of findings)
        console.log(`${rule} ${path}:${line}:${column} ${context}`)

    return 0
  }
  const baseline = readBaseline(files)

  return report(compareFindings(findings, findings, baseline, baseline))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`visible-brand: ${error.message}`)
    process.exitCode = 2
  }
}
