// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Connecting a Linear account with a pasted personal key: Linear confirms who the key belongs to
// first, then the key is sealed for its record. The same Linear account pasted again gets the new
// key in its place.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { freeName } from '../official-mcp/names'

import { fetchViewer, LinearApiError } from './api'
import {
  accountsOf,
  DEFAULT_NAME,
  failed,
  grantsForAccount,
  keyView,
  MAX_ACCOUNTS,
  notFound,
  rateLimited,
} from './connections'
import { sealAvailable, sealKey } from './seal'
import { linearKeys, ready, tokenContext } from './store'

import type { LinearFetch, LinearViewerInfo } from './api'
import type { LinearDeps, Owner } from './connections'
import type { LinearKeyConnection } from './store'
import type { LinearAccountView } from './types'

const KEY = /^lin_api_[A-Za-z0-9_-]{16,256}$/u

const invalidKey = () => new AppError(400, 'linear_key_invalid', 'Linear did not accept this key')

const isDuplicate = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** The account the key belongs to, as Linear confirms it. */
async function confirmKey(token: string, fetchImpl?: LinearFetch): Promise<LinearViewerInfo> {
  try {
    return await fetchViewer({ kind: 'key', token }, fetchImpl)
  } catch (error) {
    if (error instanceof LinearApiError) {
      if (error.status === 401 || error.status === 400) throw invalidKey()
      if (error.status === 429) throw rateLimited(error.retryAfter)
    }
    throw failed()
  }
}

async function replaceKey(existing: LinearKeyConnection, token: string, fields: object) {
  const updated = await linearKeys().findOneAndUpdate(
    { _id: existing._id },
    { $set: { ...fields, token: sealKey(token, tokenContext(existing)) } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()
  logEvent('info', 'mexerica.linear.connected', { again: true })

  return connectedView(updated)
}

async function connectedView(row: LinearKeyConnection) {
  const account = `key:${row._id.toHexString()}`

  return keyView(row, await grantsForAccount(row, account))
}

/** Inserts a new account; false when the same Linear account was added meanwhile. */
async function insertAccount(row: LinearKeyConnection): Promise<boolean> {
  try {
    await linearKeys().insertOne(row)
    logEvent('info', 'mexerica.linear.connected', { again: false })

    return true
  } catch (error) {
    if (isDuplicate(error)) return false
    throw error
  }
}

/** Connects the account of a pasted key, or gives an account already there the new key. */
export async function connectAccount(
  owner: Owner,
  key: string,
  deps: LinearDeps = {},
): Promise<LinearAccountView> {
  if (!sealAvailable())
    throw new AppError(503, 'linear_unavailable', 'Linear is not configured on this server')
  const token = key.trim()

  if (!KEY.test(token)) throw invalidKey()
  const { viewer, organization } = await confirmKey(token, deps.fetch)
  const now = new Date()
  const fields = {
    linearName: (viewer.name ?? '').slice(0, 200),
    organizationId: organization.id,
    organizationName: organization.name.slice(0, 200),
    organizationUrlKey: organization.urlKey ?? null,
    tokenTail: token.slice(-4),
    status: 'active' as const,
    updatedAt: now,
  }

  await ready()
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await linearKeys().findOne({
      teamId: owner.teamId,
      userId: owner.userId,
      linearUser: viewer.id,
    })

    if (existing) return replaceKey(existing, token, fields)
    const accounts = await accountsOf(owner)

    if (accounts.length >= MAX_ACCOUNTS) {
      throw new AppError(409, 'linear_too_many', 'At most 10 Linear accounts')
    }
    const _id = new ObjectId()
    const row: LinearKeyConnection = {
      _id,
      teamId: owner.teamId,
      userId: owner.userId,
      membership: owner.membership,
      linearUser: viewer.id,
      name: freeName(
        DEFAULT_NAME,
        accounts.map((each) => each.name),
      ),
      token: sealKey(token, tokenContext({ _id })),
      createdAt: now,
      ...fields,
    }

    if (await insertAccount(row)) return connectedView(row)
  }
  throw new AppError(502, 'linear_failed', 'Try again')
}
