import { readFileSync, writeFileSync } from 'node:fs'

const root = 'apps/desktop/electron/main/mexerica/skyberga/'
function patch(file, edits) {
  let code = readFileSync(root + file, 'utf8')
  for (const [from, to] of edits) {
    if (code.split(from).length !== 2) throw new Error(`Missing unique trace site in ${file}`)
    code = code.replace(from, to)
  }
  writeFileSync(root + file, code)
}

patch('watch/read.ts', [
  ["    if (!grant || !session || grant.mode !== 'background')", "    console.error('Watch trace: entered', !!grant, !!session, grant?.mode)\n    if (!grant || !session || grant.mode !== 'background')"],
  ["      const gate = runtime.checkCapture(grant, current, true)", "      const gate = runtime.checkCapture(grant, current, true)\n      console.error('Watch trace: capture', gate.kind, current.focused)"],
  ["    if (typeof before === 'string')", "    console.error('Watch trace: before', typeof before === 'string' ? before : 'ok')\n    if (typeof before === 'string')"],
  ["    if (typeof after === 'string')", "    console.error('Watch trace: after', typeof after === 'string' ? after : 'ok', !!snapshot)\n    if (typeof after === 'string')"],
  ["  if (!lines) return", "  console.error('Watch trace: lines', lines?.length ?? 0, !!snapshot.cut, lines?.includes('Preparando') ?? false, lines?.includes('Exportação concluída') ?? false, snapshot.nodes.map(({role}) => /^AX[A-Za-z]+$/u.test(role) ? role : 'other').join(','))\n  if (!lines) return"],
])

patch('watch/host.ts', [
  ["    const confirmed = frame", "    const confirmed = frame\n    console.error('Watch trace: start', starting, !!scope, !!scope && owns(scope), ready(), watch.active(), confirmed?.phase, grant?.mode)"],
  ["      const chosen = await core.driver.probe(signal, entry)", "      const chosen = await core.driver.probe(signal, entry)\n      console.error('Watch trace: chosen', !!chosen, signal.aborted, ready(), !!scope && owns(scope), frame === confirmed, chosen?.appPid === entry.appPid, chosen?.windowId === entry.windowId, chosen?.startTime === entry.startTime, chosen?.bundleId === entry.bundleId, chosen?.windowTitle.slice(0, 160) === entry.windowTitle)"],
])
