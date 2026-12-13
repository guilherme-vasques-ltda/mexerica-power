import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

import { LAB_CHECKS, LAB_PHASES, VOLUME_POLICY } from './box-proof-storage'
import { publishVolumeProof, qualifyVolume } from './box-qualification'

const artifacts = {
  worker: 'a'.repeat(64),
  engineHost: 'b'.repeat(64),
  piChild: 'c'.repeat(64),
  confinement: 'd'.repeat(64),
}
const image = {
  artifacts,
  cleanImage: true,
  kernel: 'test-kernel',
  volume: {
    bytes: 67108864,
    blockBytes: 4096,
    blocks: 16384,
    inodes: 2048,
    backing: 'reserved-loop',
  },
}
const rows = LAB_PHASES.flatMap((phase) =>
  LAB_CHECKS.map((name) => ({
    phase,
    case: name,
    measured: true,
    ok: true,
    detail: { count: 1 },
  })),
)

test('a clean image needs one measured success per phase and check before a receipt can exist', () => {
  const dir = mkdtempSync(join(tmpdir(), 'box-proof-'))
  const path = join(dir, 'volume-proof.json')

  try {
    for (const wrong of [
      rows.slice(1),
      rows.slice(10),
      [rows[1], ...rows.slice(1)],
      ...[
        { measured: false },
        { ok: false },
        { ok: 'true' },
        { pending: true },
        { phase: 'unknown' },
        { case: 'unknown' },
        { detail: {} },
        { detail: { text: 'invalid' } },
      ].map((value) => [{ ...rows[0], ...value }, ...rows.slice(1)]),
    ])
      expect(() => publishVolumeProof(path, artifacts, image, wrong)).toThrow()
    expect(readdirSync(dir)).toEqual([])
    publishVolumeProof(path, artifacts, image, rows)
    const data = JSON.parse(readFileSync(path, 'utf8'))

    expect(data.policy).toBe(VOLUME_POLICY)
    for (const phase of LAB_PHASES)
      expect(Object.keys(data.results[phase])).toEqual([...LAB_CHECKS])
    expect(() => publishVolumeProof(path, artifacts, image, rows)).toThrow()
    expect(readdirSync(dir)).toEqual(['volume-proof.json'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('wrong artifact, dirty image and inconsistent volume geometry are rejected', () => {
  for (const change of [
    { artifacts: { ...artifacts, engineHost: 'e'.repeat(64) } },
    { cleanImage: false },
    { volume: { ...image.volume, bytes: 1 } },
    { volume: { ...image.volume, inodes: 0 } },
  ])
    expect(() => qualifyVolume(artifacts, { ...image, ...change }, rows)).toThrow()
})
