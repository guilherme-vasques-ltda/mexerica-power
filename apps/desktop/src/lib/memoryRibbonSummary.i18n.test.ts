import assert from 'node:assert/strict'
import test from 'node:test'

// The language is read once, at import.
Object.defineProperty(globalThis, 'window', { value: { addEventListener() {} } })
Object.defineProperty(globalThis, 'navigator', { value: { languages: ['pl'] } })
const { provenanceSummary } = await import('./memoryRibbonSummary.ts')

const turn = { automatic: true, indexRide: false, usedCount: 0, loadedCount: 0 }

test('the ribbon is translated, with the plural form of the language', () => {
  const recalled = (recalledCount: number) => provenanceSummary({ ...turn, recalledCount })

  assert.equal(recalled(1), 'Przywołano 1 wspomnienie')
  assert.equal(recalled(3), 'Przywołano 3 wspomnienia')
  assert.equal(recalled(5), 'Przywołano 5 wspomnień')
  assert.equal(recalled(22), 'Przywołano 22 wspomnienia')
})

test('every framing is translated', () => {
  const older = { ...turn, automatic: false }

  assert.equal(
    provenanceSummary({ ...turn, recalledCount: 5, usedCount: 2 }),
    'Przywołano 5 wspomnień · użyte: 2',
  )
  assert.equal(
    provenanceSummary({ ...older, recalledCount: 3, loadedCount: 2 }),
    'Pokazano 3 wspomnienia · wczytane: 2',
  )
  assert.equal(
    provenanceSummary({ ...older, indexRide: true, recalledCount: 40, loadedCount: 1 }),
    'Wczytano 1 wspomnienie',
  )
  assert.equal(
    provenanceSummary({ ...older, recalledCount: 0, loadedCount: 5 }),
    'Wczytano przez wyszukiwanie: 5 wspomnień',
  )
})
