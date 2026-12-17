import { randomUUID } from 'node:crypto'
import { linkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { z } from 'zod'

import { BLOCKS, INODES } from './box-isolation-policy'
import { LAB_CHECKS, LAB_PHASES, VOLUME_POLICY } from './box-proof-storage'

const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const artifacts = z
  .object({
    worker: digest,
    engineHost: digest,
    piChild: digest,
    confinement: digest,
  })
  .strict()
const count = z.number().int().positive().safe()
const measuredImage = z
  .object({
    cleanImage: z.literal(true),
    kernel: z.string().regex(/^[a-zA-Z0-9._+-]{1,128}$/u),
    artifacts,
    volume: z
      .object({
        bytes: count.max(BLOCKS * 1024),
        blockBytes: count.max(65536),
        blocks: count,
        inodes: count.max(INODES),
        backing: z.enum(['block', 'reserved-loop']),
      })
      .strict(),
  })
  .strict()
const cell = z
  .object({
    phase: z.enum(LAB_PHASES),
    case: z.enum(LAB_CHECKS),
    measured: z.literal(true),
    ok: z.literal(true),
    detail: z.record(
      z.string().regex(/^[a-z0-9_]{1,64}$/u),
      z.union([z.boolean(), z.number().finite()]),
    ),
  })
  .strict()

export function qualifyVolume(manifest: unknown, measurements: unknown, evidence: unknown[]) {
  const expected = artifacts.parse(manifest)
  const image = measuredImage.parse(measurements)
  const { volume } = image

  if (
    volume.blockBytes * volume.blocks > volume.bytes ||
    JSON.stringify(expected) !== JSON.stringify(image.artifacts)
  )
    throw new Error('The image differs from the measured build.')
  const results: Record<string, Record<string, boolean>> = {}

  for (const entry of evidence) {
    const row = cell.parse(entry)

    const phase = results[row.phase] ?? {}

    if (!Object.keys(row.detail).length || Object.hasOwn(phase, row.case))
      throw new Error('Missing or repeated measurement.')
    phase[row.case] = row.ok
    results[row.phase] = phase
  }
  if (evidence.length !== LAB_PHASES.length * LAB_CHECKS.length)
    throw new Error('Incomplete volume proof.')

  return { version: 1, ...image, policy: VOLUME_POLICY, results }
}

export function publishVolumeProof(
  destination: string,
  manifest: unknown,
  measurements: unknown,
  evidence: unknown[],
) {
  const receipt = qualifyVolume(manifest, measurements, evidence)
  const temporary = join(dirname(destination), `.qualification-${randomUUID()}`)

  writeFileSync(temporary, JSON.stringify(receipt), { flag: 'wx', mode: 0o444 })
  try {
    linkSync(temporary, destination)
  } finally {
    unlinkSync(temporary)
  }
}
