import { readFileSync, writeFileSync } from 'node:fs'

const path = 'apps/desktop/electron/main/mexerica/skyberga/annotations/layout.ts'
const source = readFileSync(path, 'utf8')
const before = "  return space ? [{ op: 'text', x: space.x, y: space.y, text }] : []"
if (!source.includes(before)) throw new Error('Cannot instrument Finder note placement')
writeFileSync(path, source.replace(before, `
  if (text === 'Aqui ficam seus recibos' && spot) {
    const exclusions = localExclusion(snapshot.windowFrame, hud)
    const shifted = shiftedNoteSlots(beside, occupied, spot)
    console.error('Finder note geometry:', JSON.stringify({
      frame: snapshot.windowFrame, spot, hud, exclusions, shifted, space,
      blockers: occupied.filter((box) => box.x < 710 && box.y < 320),
    }))
  }
${before}`))
