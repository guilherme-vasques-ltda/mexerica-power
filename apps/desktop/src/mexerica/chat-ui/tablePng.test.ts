import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { themes } from '../../../../../packages/design-tokens/src/tokens.mjs'
import { graphite, porcelain } from '../theme/classicPalettes.ts'
import { mexericaLight } from '../theme/lightPalette.ts'

import {
  computeTableCanvasScale,
  resolveTableBackdropFallback,
  TABLE_PNG_MAX_CANVAS_AREA,
  TABLE_PNG_MAX_CANVAS_SIDE,
  TABLE_PNG_MAX_SCALE,
} from './tablePng.ts'

test('computeTableCanvasScale clamps by max scale, max side and max area', () => {
  assert.equal(computeTableCanvasScale(400, 200, 1), 1)
  assert.equal(computeTableCanvasScale(400, 200, 2), 2)
  assert.equal(computeTableCanvasScale(400, 200, 5), TABLE_PNG_MAX_SCALE)
  assert.equal(computeTableCanvasScale(400, 200, 0), 1)

  const sideScale = computeTableCanvasScale(TABLE_PNG_MAX_CANVAS_SIDE * 2, 100, 2)

  assert.equal(sideScale, 0.5)

  const areaScale = computeTableCanvasScale(8000, 8000, 2)

  assert.ok(
    Math.floor(8000 * areaScale) * Math.floor(8000 * areaScale) <= TABLE_PNG_MAX_CANVAS_AREA,
  )
  assert.ok(areaScale < 1)
})

test('resolveTableBackdropFallback returns surface.sheet token for all 4 themes', () => {
  assert.equal(resolveTableBackdropFallback('mexerica:dark'), themes.dark['surface.sheet'])
  assert.equal(resolveTableBackdropFallback('mexerica:light'), mexericaLight['surface.sheet'])
  assert.equal(resolveTableBackdropFallback('classic:dark'), graphite['surface.sheet'])
  assert.equal(resolveTableBackdropFallback('classic:light'), porcelain['surface.sheet'])
})

test('tablePng.ts does not use foreignObject or hardcoded hex/rgb colors', () => {
  const source = readFileSync(join(import.meta.dirname, 'tablePng.ts'), 'utf8')

  assert.doesNotMatch(source, /foreignObject/i)
  assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/)
})
