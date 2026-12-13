import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const digest = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`

export function checkWiki(directory) {
  const root = realpathSync(directory)
  const wiki = join(root, 'openwiki')

  function local(path) {
    const file = realpathSync(path)

    if (!file.startsWith(root + sep)) throw new Error('Reference outside repository')

    return file
  }
  const read = (path) => readFileSync(local(path), 'utf8')
  const json = (path) => JSON.parse(read(path))
  const manifest = json(join(wiki, '.page-manifest.json')).pages
  const files = readdirSync(wiki, { recursive: true }).map((path) => join(wiki, path))
  const pages = files.filter((file) => file.endsWith('.md'))

  function checkSource({ resource, version: stamp }, key) {
    const match = /^repo:\/\/([^#]+)(?:#L(\d+)(?:-L(\d+))?)?$/u.exec(resource)

    if (!match) throw new Error(`Invalid evidence: ${key}`)
    const [, path, first, last = first] = match
    const content = read(resolve(root, path))
    const lines = content.split(/(?<=\n)/u)

    if (first && (Number(first) < 1 || Number(last) < Number(first) || Number(last) > lines.length))
      throw new Error(`Invalid range: ${resource}`)
    const hash = digest(first ? lines.slice(Number(first) - 1, Number(last)).join('') : content)
    const expected = first ? `repo-lines-v1:${hash}:` : `repo-file-v1:${hash}`

    if (first ? !stamp.startsWith(expected) : stamp !== expected)
      throw new Error(`Review changed evidence in ${key}: ${resource}`)

    return `repo://${path}`
  }
  function checkPage(file, text) {
    let count = 0
    const key = relative(wiki, file).split(sep).join('/')
    const sidecar = json(join(wiki, '.claims', key.replace(/\.md$/u, '.json')))
    const version = digest(text)

    if (manifest[`/openwiki/${key}`]?.pageVersion !== version || sidecar.pageVersion !== version)
      throw new Error(`Page metadata out of date: ${key}`)
    const sources = new Set([...text.matchAll(/^ +resource: (repo:\/\/.+)$/gmu)].map((m) => m[1]))
    const cited = new Set()

    if (!sidecar.claims.length) throw new Error(`No claims: ${key}`)
    for (const claim of sidecar.claims) {
      if (!claim.evidence.length) throw new Error(`No evidence: ${key}`)
      for (const item of claim.evidence) {
        cited.add(checkSource(item, key))
        count++
      }
    }
    if (sources.size !== cited.size || [...cited].some((source) => !sources.has(source)))
      throw new Error(`Source list out of date: ${key}`)

    return count
  }
  function followLinks(file, text) {
    for (const [, link] of text.matchAll(/\]\(([^)]+)\)/gu)) {
      if (/^https?:\/\//u.test(link)) continue
      const [path, anchor] = link.split('#')
      let target = path ? local(resolve(dirname(file), decodeURIComponent(path))) : file

      if (statSync(target).isDirectory()) target = local(join(target, 'index.md'))
      if (target.startsWith(wiki + sep) && target.endsWith('.md')) queue.push(target)
      if (anchor && target.endsWith('.md')) {
        const headings = [...read(target).matchAll(/^#+ (.+)$/gmu)].map(([, title]) =>
          title
            .toLowerCase()
            .replace(/[^\p{L}\p{N}_ -]/gu, '')
            .replaceAll(' ', '-'),
        )

        if (!headings.includes(anchor)) throw new Error(`Missing heading: ${link}`)
      }
    }
  }
  const visited = new Set()
  const queue = [join(wiki, 'index.md')]
  let evidence = 0

  while (queue.length) {
    const file = queue.pop()

    if (visited.has(file)) continue
    visited.add(file)
    const text = read(file)

    followLinks(file, text)
    if (basename(file) === 'index.md') continue
    evidence += checkPage(file, text)
  }
  for (const page of pages)
    if (!visited.has(page)) throw new Error(`Unreachable: ${relative(wiki, page)}`)
  const concepts = pages.filter((file) => basename(file) !== 'index.md').length
  const sidecars = files.filter(
    (file) => file.startsWith(join(wiki, '.claims') + sep) && file.endsWith('.json'),
  )

  if (concepts !== Object.keys(manifest).length || concepts !== sidecars.length)
    throw new Error('Orphaned page metadata')

  return { pages: pages.length, concepts, evidence }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(checkWiki(process.cwd()))
