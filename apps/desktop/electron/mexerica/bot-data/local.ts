import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'

import { describeDataset, digest, extendsDataset, parseRequest, requireValue } from './contract.ts'
import { parameters } from './guidance.ts'
import { createFile, disposalPlan, privateRoot, sizes } from './private-files.ts'

import type { SavedRecord } from '../../../src/mexerica/bot-data/records.ts'
import type { Context, Dataset, Right } from './contract.ts'

type Row = { key: string; date: string; value: number; updated: number; revision: number }
type Preview = { dataset: string; count: number; version: number }

export function localData(root: string, current: () => Context) {
  const ctx = structuredClone(current())
  const { server, owner, actor, team, bot, device, runtime, conversation, turn, purpose } = ctx
  const catalog = new Map(ctx.datasets.map((d) => [d.id, d]))

  requireValue(catalog.size === ctx.datasets.length && catalog.size <= 50)
  const pathOf = (id: string) =>
    join(root, `${digest(server, owner, team, device, bot, purpose, id)}.sqlite`)
  let pending: Preview | undefined

  function check(right: Right, signal?: AbortSignal) {
    signal?.throwIfAborted()
    requireValue(
      [ctx.supported, ctx.privateTurn, ctx.privateContinuity, ctx.sourceReady].every((flag) =>
        Object.is(flag, true),
      ) &&
        [server, owner, actor, team, bot, device, runtime, conversation, turn, purpose].every(
          (v) => typeof v === 'string' && v.trim(),
        ) &&
        owner === actor &&
        Number.isSafeInteger(ctx.revision) &&
        ctx.permissions.includes(right) &&
        isDeepStrictEqual(ctx, current()) &&
        privateRoot(root),
    )
  }
  function dataset(id: unknown) {
    requireValue(typeof id === 'string')
    const d = catalog.get(id)

    requireValue(d?.id && d.unit && d.source && d.name)

    return d
  }
  function access<T>(
    id: string,
    right: Right,
    fn: (db: DatabaseSync) => T,
    signal?: AbortSignal,
  ): T {
    check(right, signal)
    const path = pathOf(id)
    const writing = right === 'save' || right === 'correct' || right === 'remove'
    const files = sizes(path)
    const exists = files.main > 0

    if (!exists && right === 'save') {
      requireValue(files.auxiliary === 0)
      createFile(path)
    }
    const memory = !exists && right !== 'save'
    const db = new DatabaseSync(memory ? ':memory:' : path, {
      readOnly: !writing && !memory,
      enableDoubleQuotedStringLiterals: false,
    })

    try {
      if (writing) db.exec('BEGIN IMMEDIATE')
      const schema = describeDataset(dataset(id))

      if (!exists) {
        db.exec(`CREATE TABLE facts(key TEXT,date TEXT,value INTEGER NOT NULL,updated INTEGER NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(key,date)) STRICT;
          CREATE TABLE state(version INTEGER NOT NULL,schema TEXT NOT NULL) STRICT`)
        db.prepare('INSERT INTO state VALUES(0,?)').run(schema)
      }
      if (right !== 'recover') {
        const stored = db.prepare('SELECT schema FROM state').get()?.schema

        requireValue(extendsDataset(stored, schema))
        if (writing && stored !== schema) db.prepare('UPDATE state SET schema=?').run(schema)
      }
      const result = fn(db)

      check(right, signal)
      if (writing) db.exec('COMMIT')

      return result
    } finally {
      db.close()
    }
  }
  function visible(d: Dataset, row: Row): SavedRecord & { revision: number; key: string } {
    const { key, date, updated, value, revision } = row

    requireValue(Object.hasOwn(d.labels, key))

    return {
      id: digest(pathOf(d.id), key, date),
      key,
      date,
      updated,
      value,
      revision,
      label: d.labels[key],
      dataset: d.name,
      source: d.source,
      bot,
      purpose,
      unit: d.unit,
    }
  }
  function rows(d: Dataset, from = '0000-01-01', to = '9999-12-31', signal?: AbortSignal) {
    return access(
      d.id,
      'read',
      (db) =>
        (
          db
            .prepare(
              'SELECT * FROM facts WHERE date BETWEEN ? AND ? ORDER BY updated DESC,key,date LIMIT 1000',
            )
            .all(from, to) as Row[]
        ).map((r) => visible(d, r)),
      signal,
    )
  }
  function snapshot(db: DatabaseSync, id: string): Preview {
    const row = db.prepare('SELECT version,(SELECT COUNT(*) FROM facts) AS count FROM state').get()!

    return { dataset: id, count: Number(row.count), version: Number(row.version) }
  }
  function preview(id: string) {
    check('read')
    const d = dataset(id)

    pending = Object.freeze(access(d.id, 'preview', (db) => snapshot(db, d.id)))

    return pending
  }
  function remove(plan: Preview, confirmed: boolean) {
    requireValue(Object.is(confirmed, true) && plan === pending)
    pending = undefined
    check('read')
    access(plan.dataset, 'remove', (db) => {
      requireValue(isDeepStrictEqual(plan, snapshot(db, plan.dataset)))
      db.exec('DELETE FROM facts; UPDATE state SET version=version+1')
    })
  }
  function recover(id: string) {
    check('read')

    return access(dataset(id).id, 'recover', (db) => {
      const schema = db.prepare('SELECT schema FROM state').get()?.schema

      requireValue(typeof schema === 'string')
      const original = JSON.parse(schema) as Dataset

      requireValue(original.id === id && describeDataset(original) === schema)

      return (
        db.prepare('SELECT * FROM facts ORDER BY updated DESC LIMIT 1000').all() as Row[]
      ).map((row) => visible(original, row))
    })
  }
  function disposal(id: string) {
    check('read')
    check('preview')
    const path = pathOf(dataset(id).id)

    check('recover')
    const plan = disposalPlan(
      path,
      (db) => snapshot(db, id),
      () => check('remove'),
    )

    check('recover')

    return plan
  }
  function measure() {
    check('read')
    const result = Array.from(catalog.values(), (d) => {
      const identity = {
        id: digest(pathOf(d.id)),
        dataset: d.id,
        name: d.name,
        bot,
        measured: Date.now(),
      }

      try {
        const files = sizes(pathOf(d.id))
        const details = files.main
          ? access(d.id, 'read', (db) => {
              const page = Number(db.prepare('PRAGMA page_size').get()!.page_size)
              const free = Number(db.prepare('PRAGMA freelist_count').get()!.freelist_count)
              const last = db.prepare('SELECT MAX(updated) AS last FROM facts').get()!.last

              return { reusable: page * free, updated: last === null ? null : Number(last) }
            })
          : { reusable: 0, updated: null }

        return { ...identity, ...files, ...details }
      } catch {
        return { ...identity, main: null, auxiliary: null, reusable: null, updated: null }
      }
    })

    check('read')

    return result
  }
  function execute(input: unknown, signal: AbortSignal) {
    check('read', signal)
    const args = parseRequest(input)
    const { op } = args

    if (op === 'list') return { datasets: [...catalog.keys()] }
    const d = dataset(args.dataset)

    if (op === 'describe') return { ...d, primary: ['key', 'date'], valueType: 'integer' }
    if (op === 'preview') {
      check('preview', signal)

      return access(d.id, 'read', (db) => snapshot(db, d.id), signal)
    }
    if ('from' in args) {
      if (op === 'export') check('export', signal)
      const items = rows(d, args.from, args.to, signal)

      if (op === 'sum')
        return {
          total: items.length ? items.reduce((sum, item) => sum + item.value, 0) : null,
          count: items.length,
          unit: d.unit,
        }
      if (op === 'export') return { format: 'json', rows: items }

      return { rows: items.slice(0, 100), truncated: items.length > 100 }
    }
    requireValue('key' in args && Object.hasOwn(d.labels, args.key))
    const { key, date, value, expected } = args

    return access(
      d.id,
      args.op,
      (db) => {
        const old = db.prepare('SELECT * FROM facts WHERE key=? AND date=?').get(key, date) as
          Row | undefined

        if (old?.value === value && old.revision === expected + 1) return { duplicate: true }
        requireValue((old?.revision ?? 0) === expected && (old || snapshot(db, d.id).count < 1000))
        const row = { key, date, value, updated: Date.now(), revision: expected + 1 }

        db.prepare('INSERT OR REPLACE INTO facts VALUES(?,?,?,?,?)').run(
          key,
          date,
          value,
          row.updated,
          row.revision,
        )
        db.exec('UPDATE state SET version=version+1')

        return { receipt: visible(d, row) }
      },
      signal,
    )
  }

  return {
    records: () => {
      check('read')

      return Array.from(catalog.values()).flatMap((d) => rows(d))
    },
    measure,
    preview,
    remove,
    recover,
    disposal,
    tool: {
      name: 'local_data',
      description: 'Authorized local measurements. Load local-data first.',
      parameters,
      async run(input: unknown, signal: AbortSignal) {
        const result = execute(input, signal)

        check('read', signal)

        return JSON.stringify(result)
      },
    },
  }
}
