import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { teamGrant } from '@/lib/agent/devices/access-audit'
import { agentDevices, insertBoxAgentDevice } from '@/lib/agent/devices/store'
import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { rebindRenewal } from '../cloud-commerce/renewal-state'
import { eligibleMachines, healthyMachine, renewGeneration } from '../cloud-stock/machines'
import { admit } from '../cloud-stock/operator'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { enrolledInstall } from './current'
import { endPreviousInstall } from './reinstall'

import type { Operator } from '../cloud-stock/operator'
import type { IsolationProof, StockOrder } from '../cloud-stock/store'
import type { ClientSession } from 'mongodb'
import type { Install } from './current'

type Relocation = { teamId: string; orderId: string; target: Install; restoreId: string }
type Evidence = Pick<IsolationProof, 'method' | 'reference'>
type VerifyIsolation = (request: { source: Install; evidence: Evidence }) => Promise<boolean>

const unavailable = () =>
  new AppError(409, 'machine_unavailable', 'The destination computer is not ready')
const changed = () => new AppError(409, 'relocation_changed', 'This is not the pending relocation')

const matches = (target: Install, order: StockOrder) =>
  target.machineId === order.machineId && target.generation === order.generation

const pending = ({ teamId, orderId, restoreId, target }: Relocation) => ({
  _id: orderId,
  teamId,
  status: 'linked' as const,
  reclaimingAt: { $exists: false },
  'relocation.restoreId': restoreId,
  'relocation.target.machineId': target.machineId,
  'relocation.target.generation': target.generation,
})

/** Reserve the exact destination install. For an in-place restore it must already be re-enrolled. */
export async function startRelocation(
  operator: Operator,
  input: Relocation,
  now = new Date(),
): Promise<void> {
  await admit(operator, 'stock.order.relocate', now)
  const { teamId, orderId, target, restoreId } = input

  if (!/^[\w-]{1,64}$/.test(restoreId)) throw changed()
  let old: string | undefined

  await withTransaction(async (session) => {
    old = undefined
    const order = await stockOrders().findOne(
      { _id: orderId, teamId, status: 'linked', reclaimingAt: { $exists: false } },
      { session },
    )

    if (!order?.deviceId) throw changed()
    if (order.previous?.restoreId === restoreId) {
      if (!matches(target, order) || order.relocation) throw changed()

      return
    }
    const sameMachine = target.machineId === order.machineId

    if (order.relocation) {
      const staged = order.relocation

      if (
        staged.restoreId !== restoreId ||
        staged.target.machineId !== target.machineId ||
        staged.target.generation !== target.generation
      )
        throw changed()

      old = order.machineId

      return
    }
    if (sameMachine && target.generation <= order.generation) throw unavailable()
    const reserved = await stockMachines().updateOne(
      {
        ...(sameMachine ? healthyMachine(now) : eligibleMachines(now)),
        _id: target.machineId,
        generation: target.generation,
        orderId: sameMachine ? orderId : { $exists: false },
      },
      { $set: { orderId, restoreId } },
      { session },
    )

    if (!reserved.matchedCount || !(await enrolledInstall(target, session))) throw unavailable()
    if (!sameMachine) {
      const source = await stockMachines().findOne({ _id: order.machineId, orderId }, { session })

      if (!source) throw changed()
      if (source.generation === order.generation) {
        if (!(await renewGeneration(source._id, source.generation, now, session))) throw changed()
      }
      await stockMachines().updateOne(
        { _id: source._id, orderId },
        { $set: { blocked: true } },
        { session },
      )
    }
    const staged = await stockOrders().updateOne(
      {
        _id: orderId,
        teamId,
        deviceId: order.deviceId,
        status: 'linked',
        reclaimingAt: { $exists: false },
        relocation: { $exists: false },
      },
      { $set: { relocation: { target, restoreId, startedAt: now } } },
      { session },
    )

    if (!staged.matchedCount) throw changed()

    old = order.machineId
  })

  if (old) await endPreviousInstall(old)
}

export async function confirmIsolation(
  operator: Operator,
  input: Relocation,
  evidence: Evidence,
  verify: VerifyIsolation,
  now = new Date(),
): Promise<void> {
  await admit(operator, 'stock.order.isolated', now)
  const filter = pending(input)
  const order = await stockOrders().findOne(filter)

  if (!order) throw changed()
  if (order.relocation?.isolated) return
  if (
    !['powered_off', 'wiped', 'network_isolated'].includes(evidence.method) ||
    !/^[\w-]{1,64}$/.test(evidence.reference)
  )
    throw new AppError(400, 'invalid_reference', 'Invalid isolation evidence')
  const source = { machineId: order.machineId, generation: order.generation }

  if (source.machineId === input.target.machineId && evidence.method !== 'wiped')
    throw new AppError(
      409,
      'isolation_unproven',
      'An in-place restore needs proof of a clean reinstall',
    )
  if (!(await verify({ source, evidence })))
    throw new AppError(
      409,
      'isolation_unproven',
      'The old install is not confirmed stopped or isolated',
    )
  await endPreviousInstall(source.machineId)
  const recorded = await stockOrders().updateOne(
    { ...filter, ...source, 'relocation.isolated': { $exists: false } },
    { $set: { 'relocation.isolated': { ...evidence, operatorId: operator.id, at: now } } },
  )

  if (
    !recorded.matchedCount &&
    !(await stockOrders().findOne({ ...filter, 'relocation.isolated': { $exists: true } }))
  )
    throw changed()
}

async function holdDestination(input: Relocation, now: Date, session: ClientSession) {
  const { orderId, restoreId, target } = input
  const install = { _id: target.machineId, generation: target.generation }
  const machine = await stockMachines().updateOne(
    {
      ...healthyMachine(now),
      ...install,
      orderId,
      restoreId,
    },
    { $unset: { restoreId: '' } },
    { session },
  )

  if (!machine.matchedCount || !(await enrolledInstall(target, session))) throw unavailable()
}

/** After restore: activate the reserved install once. No data, Vault readers or sessions move. */
export async function rotateIdentity(
  operator: Operator,
  input: Relocation,
  now = new Date(),
): Promise<void> {
  await admit(operator, 'stock.order.relocated', now)
  const { teamId, orderId, restoreId, target } = input
  const deviceId = randomUUID()

  await withTransaction(async (session) => {
    const order = await stockOrders().findOne(
      { _id: orderId, teamId, status: 'linked' },
      { session },
    )

    if (order?.previous?.restoreId === restoreId && matches(target, order) && !order.relocation)
      return
    if (
      !order?.deviceId ||
      order.relocation?.restoreId !== restoreId ||
      order.relocation.target.machineId !== target.machineId ||
      order.relocation.target.generation !== target.generation
    )
      throw changed()
    const { userId, relocation } = order
    const { isolated } = relocation

    if (!isolated)
      throw new AppError(
        409,
        'isolation_unproven',
        'The old install is not confirmed stopped or isolated',
      )
    if (!ObjectId.isValid(userId) || !ObjectId.isValid(teamId)) throw changed()
    const team = await db()
      .collection('teams')
      .updateOne(
        {
          _id: new ObjectId(teamId),
          deletedAt: { $exists: false },
          members: { $elemMatch: { userId: new ObjectId(userId), deletedAt: { $exists: false } } },
        },
        { $inc: { boxRegistrationRevision: 1 } },
        { session },
      )

    if (!team.matchedCount) throw changed()
    await holdDestination(input, now, session)
    const oldDevice = {
      userId,
      deviceId: order.deviceId,
      'box.teamId': teamId,
      'box.provider': 'stock' as const,
    }
    const old = await agentDevices().findOneAndUpdate(
      oldDevice,
      { $set: { 'box.retiredAt': now }, $unset: { credentialHash: '' } },
      { session },
    )

    if (!old) throw changed()
    const moved = { ...target, deviceId }
    const updated = await stockOrders().updateOne(
      pending(input),
      {
        $set: {
          ...moved,
          previous: {
            machineId: order.machineId,
            generation: order.generation,
            deviceId: order.deviceId,
            restoreId,
            isolated,
          },
        },
        $unset: { relocation: '' },
      },
      { session },
    )

    if (!updated.matchedCount) throw changed()
    await insertBoxAgentDevice(
      userId,
      {
        deviceId,
        label: old.label,
        platform: 'linux',
        allowLocalExec: false,
        box: { provider: 'stock', teamId, ...(old.box?.agentOnly ? { agentOnly: true } : {}) },
      },
      teamGrant(old, teamId),
      false,
      session,
    )
    await rebindRenewal(order, { ...order, ...moved }, session)
  })
}
