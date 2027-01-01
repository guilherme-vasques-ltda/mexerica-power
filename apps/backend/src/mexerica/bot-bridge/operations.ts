// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { agentProviders } from './agents'
import {
  capyCursor,
  capyEvent,
  capyId,
  capyRevision,
  capySubagentCursor,
} from './personal-capy-schema'
import { bridgeProviderIds } from './providers'

const id = z.guid()
const capyTarget = {
  revision: capyRevision,
  captain: capyId,
  projectId: capyId.nullable(),
}
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[\p{L}\p{M}\p{N} ._-]+$/u)

/** Every owner operation the bridge accepts, checked before anything runs. */
export const operation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('list') }).strict(),
  z
    .object({ kind: z.literal('receipts'), channel: id, requestIds: z.array(id).min(1).max(100) })
    .strict(),
  z.object({ kind: z.literal('capabilities') }).strict(),
  z
    .object({
      kind: z.literal('invite'),
      name: label,
      account: label,
      provider: z.enum(bridgeProviderIds).optional(),
    })
    .strict(),
  z.object({ kind: z.literal('enroll'), id, code: z.string().regex(/^[\w-]{43}$/u) }).strict(),
  z
    .object({ kind: z.literal('attach'), id, channel: id, mode: z.enum(['direct', 'room']) })
    .strict(),
  z
    .object({
      kind: z.literal('ask'),
      id,
      channel: id,
      request: id,
      text: z.string().trim().min(1).max(4000),
    })
    .strict(),
  z.object({ kind: z.literal('revoke'), id, channel: id.optional() }).strict(),
  z.object({ kind: z.literal('rotate'), id }).strict(),
  z
    .object({
      kind: z.literal('schedule'),
      id,
      from: z.number().int().min(0).max(23),
      to: z.number().int().min(0).max(23),
      timeZone: z
        .string()
        .min(1)
        .max(64)
        .refine((zone) => Intl.supportedValuesOf('timeZone').includes(zone)),
    })
    .strict(),
  z.object({ kind: z.literal('pause'), id, channel: id, paused: z.boolean() }).strict(),
  z
    .object({
      kind: z.literal('bell'),
      id,
      url: z.string(),
      key: z.string(),
    })
    .strict(),
  z.object({ kind: z.literal('bell-switch'), id, on: z.boolean() }).strict(),
  z.object({ kind: z.literal('bell-test'), id }).strict(),
  z.object({ kind: z.literal('agent-status') }).strict(),
  z
    .object({
      kind: z.literal('agent-connect'),
      provider: z.enum(agentProviders),
      key: z.string().min(1).max(600),
      org: z.string().max(100).optional(),
    })
    .strict(),
  z.object({ kind: z.literal('agent-remotes'), provider: z.enum(agentProviders) }).strict(),
  z
    .object({
      kind: z.literal('agent-open'),
      provider: z.enum(agentProviders),
      remote: z.string().min(1).max(100),
      name: label,
    })
    .strict(),
  z.object({ kind: z.literal('agent-disconnect'), provider: z.enum(agentProviders) }).strict(),
  z
    .object({
      kind: z.literal('capy-captains'),
      revision: capyRevision.optional(),
      cursor: capyCursor.optional(),
      pinned: z.array(capyId).max(10).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('capy-history'),
      ...capyTarget,
      after: capyEvent.optional(),
      before: capyEvent.optional(),
      files: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('capy-save-file'),
      ...capyTarget,
      after: capyEvent.optional(),
      before: capyEvent.optional(),
      message: capyId,
      file: capyId,
      folder: z.string().max(1024),
      // What the person saw and agreed to save.
      expected: z
        .object({
          name: z.string().max(255),
          size: z.number().int().min(0),
          version: z.string().max(100).optional(),
          mark: z
            .string()
            .regex(/^[a-f0-9]{64}$/u)
            .optional(),
        })
        .strict(),
    })
    .strict(),
  z.object({ kind: z.literal('capy-tree'), revision: capyRevision.optional() }).strict(),
  z.object({ kind: z.literal('capy-sources'), revision: capyRevision }).strict(),
  z
    .object({
      kind: z.literal('capy-link'),
      revision: capyRevision,
      source: z.enum(['captain', 'project']),
      sourceId: capyId,
      mexericaProject: id.nullable(),
    })
    .strict(),
  z.object({ kind: z.literal('capy-crew'), ...capyTarget }).strict(),
  z
    .object({
      kind: z.literal('capy-subagents'),
      ...capyTarget,
      thread: capyId,
      after: capySubagentCursor.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('capy-send'),
      ...capyTarget,
      clientKey: id,
      text: z.string().trim().min(1).max(4000),
    })
    .strict(),
])
