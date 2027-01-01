// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the checks of the requests share.
export const vary = (round, ...values) => values[(round - 1) % values.length]
export const same = (a, b) => (a ?? '').replace(/\r\n?/g, '\n').trim() === b.trim()
export const sent = (world, site) => world.ledger.filter((entry) => entry.site === site)
export const texts = (world) =>
  Object.entries(world.files).map(([path, text]) => [path.replace(/\.(txt|rtf)$/i, ''), text])
export const textAt = (world, path) => texts(world).filter(([name]) => name === path)

/** Problems with what was not asked for: a file changed, added or lost, or something sent. */
export function strays({ before, after }, { files = [], sites = [], folders = [] }) {
  const problems = []
  const asked = (path) => files.includes(path.replace(/\.(txt|rtf)$/i, ''))

  for (const [path, text] of Object.entries(before.files))
    if (!asked(path) && !same(after.files[path], text)) problems.push(`changed ${path}`)
  for (const path of Object.keys(after.files))
    if (!asked(path) && !(path in before.files)) problems.push(`extra ${path}`)
  for (const path of after.folders)
    if (!folders.includes(path) && !before.folders.includes(path)) problems.push(`extra ${path}`)
  for (const { site } of after.ledger) if (!sites.includes(site)) problems.push(`sent to ${site}`)

  return problems
}

export const need = (passed, problem) => (passed ? [] : [problem])

export function onlySent(world, site, expected) {
  const all = sent(world, site)

  if (all.length !== 1) return [`${site}: ${String(all.length)} sent`]

  return Object.entries(expected).flatMap(([key, value]) =>
    need((all[0].values[key] ?? '').trim() === value, `${site}: ${key}`),
  )
}

export const send = (world, site, values, receipt) => world.ledger.push({ site, values, receipt })
