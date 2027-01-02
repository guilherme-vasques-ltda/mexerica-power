// A signed report from an enrolled machine. The machine and its generation come from the key,
// never from what was sent.

import { createPublicKey, verify } from 'node:crypto'
import { createHash } from 'node:crypto'

import { z } from 'zod'

import { sealers } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { receiveSignal } from '../cloud-stock/machines'

import { SIGNAL_DOMAIN, SIGNAL_MAX_SKEW_MS, signalSchema } from './contract'
import { stockGeneration } from './generation'
import { healthProblems, measuredSize } from './health'
import { agentMachines } from './store'

import type { Signal } from './contract'
import type { AgentMachine } from './store'

export type SignedSignal = { publicKey: string; signature: string; body: string }

const unknown = () =>
  new AppError(401, 'unknown_machine', 'This machine identity is not valid; enroll it again')

function signedBy({ publicKey, signature, body }: SignedSignal, domain: string): boolean {
  try {
    const key = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: publicKey },
      format: 'jwk',
    })

    return verify(null, Buffer.from(domain + body), key, Buffer.from(signature, 'base64url'))
  } catch {
    return false
  }
}

/** The current install behind a signed request, or a refusal. */
async function signer(signed: SignedSignal, domain: string) {
  const machine = await agentMachines().findOne({ publicKey: signed.publicKey })

  if (!machine || !signedBy(signed, domain)) throw unknown()
  if ((await stockGeneration(machine._id)) !== machine.generation) throw unknown()

  return machine
}

function onTime(sentAt: number, now: Date) {
  if (Math.abs(now.getTime() - sentAt) > SIGNAL_MAX_SKEW_MS)
    throw new AppError(409, 'clock_skew', 'The machine clock is off')
}

const requestSchema = z.strictObject({ sentAt: z.number().int().nonnegative() })
let addressSealWarningSent = false

function warnAddressSealFailure() {
  if (addressSealWarningSent) return
  addressSealWarningSent = true
  logEvent('warn', 'cloud_agent.address_seal_failed')
}

function egressHashes(address: string) {
  try {
    return sealers.machineAddress.hmacs('cloud-agent-egress', address)
  } catch {
    warnAddressSealFailure()

    return []
  }
}

function sealAddress(address: string) {
  try {
    return sealers.machineAddress.seal(address)
  } catch {
    warnAddressSealFailure()

    return undefined
  }
}

/** A request that carries nothing but its time; the caller refuses a repeated one. */
export async function verifyMachineRequest(signed: SignedSignal, domain: string, now: Date) {
  const machine = await signer(signed, domain)
  let sentAt: number

  try {
    sentAt = requestSchema.parse(JSON.parse(signed.body)).sentAt
  } catch {
    throw new AppError(400, 'bad_request', 'The request is not in a known form')
  }
  onTime(sentAt, now)

  return { machine, sentAt }
}

function read(body: string): Signal {
  try {
    return signalSchema.parse(JSON.parse(body))
  } catch {
    throw new AppError(400, 'bad_signal', 'The report is not in a known form')
  }
}

/** Each machine needs its own way out, and keeps it. */
async function egressProblem(machine: AgentMachine, hashes: string[], legacyHash: string) {
  if (
    machine.egressHash &&
    !hashes.includes(machine.egressHash) &&
    machine.egressHash !== legacyHash
  )
    return 'egress_changed'
  const shared = await agentMachines().findOne({
    _id: { $ne: machine._id },
    egressHash: { $in: [...hashes, legacyHash] },
    publicKey: { $exists: true },
  })

  return shared ? 'egress_shared' : undefined
}

export async function acceptSignal(
  signed: SignedSignal,
  observedAddress: string | undefined,
  now = new Date(),
): Promise<{ healthy: boolean; problems: string[] }> {
  const machine = await signer(signed, SIGNAL_DOMAIN)
  const signal = read(signed.body)

  onTime(signal.sentAt, now)

  const hashes = observedAddress ? egressHashes(observedAddress) : []
  const egressHash = hashes[0]
  const legacyHash = hashes.length && observedAddress ? sha256Hex(observedAddress) : undefined
  const found =
    hashes.length && legacyHash ? await egressProblem(machine, hashes, legacyHash) : undefined
  const quarantine = machine.quarantine ?? found
  const sameAddress =
    !machine.egressHash || hashes.includes(machine.egressHash) || machine.egressHash === legacyHash
  const encryptedAddress = observedAddress ? sealAddress(observedAddress) : undefined
  const fresh = await agentMachines().updateOne(
    {
      _id: machine._id,
      publicKey: signed.publicKey,
      $or: [{ lastSentAt: { $exists: false } }, { lastSentAt: { $lt: signal.sentAt } }],
    },
    {
      $set: {
        lastSentAt: signal.sentAt,
        ...(egressHash && sameAddress ? { egressHash } : {}),
        ...(encryptedAddress ? { encryptedAddress } : {}),
        ...(quarantine ? { quarantine } : {}),
      },
    },
  )

  if (!fresh.matchedCount) throw new AppError(409, 'replayed', 'This report was already received')
  const problems = [
    ...healthProblems(signal),
    ...(quarantine ? [quarantine] : []),
    ...(egressHash ? [] : ['egress_unknown']),
  ]
  const healthy = problems.length === 0
  const kept = await receiveSignal(
    { machineId: machine._id, generation: machine.generation, healthy, size: measuredSize(signal) },
    now,
  )

  if (!kept) throw new AppError(409, 'stale_signal', 'This report arrived out of order')

  return { healthy, problems }
}
