import { readFileSync, writeFileSync } from 'node:fs'

const path = 'apps/desktop/electron/main/mexerica/skyberga/annotations/layout.ts'
const source = readFileSync(path, 'utf8')
const before = '  const placements = [\n'
if (!source.includes(before)) throw new Error('Cannot instrument Finder note placement')
writeFileSync(path, source.replace(before, `
  if (text === 'Aqui ficam seus recibos') {
    console.error('Finder note geometry:', JSON.stringify({
      frame: snapshot.windowFrame,
      spot,
      slots: beside.map((box) => ({
        box, within: box.y >= 35 && within(box, size, 8),
        blockers: snapshot.nodes.flatMap((node) =>
          occupiedPlaces({ ...snapshot, nodes: [node] })
            .filter((bounds) => overlap(box, bounds))
            .map((bounds) => ({ role: node.role, bounds }))),
        hud: localExclusion(snapshot.windowFrame, hud).some((bounds) => overlap(box, bounds)),
      })),
    }))
  }
${before}`))
