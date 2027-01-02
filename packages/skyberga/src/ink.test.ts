// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { v14Fixtures, v15Fixtures } from './fixtures.ts'
import {
  checkInkBudget,
  containsSecretRequest,
  formatInkClearedForModel,
  formatInkForModel,
  INK_LIMITS,
  parseInkLines,
  sanitizeInkText,
  validateInkRequest,
} from './ink.ts'
import { isLiveTool, routeLiveTool } from './v1.4.ts'
import {
  isLiveToolV15,
  LIVE_TOOLS_V15,
  routeLiveToolV15,
  SKYBERGA_CONTRACT_VERSION,
  supportsContractVersion,
} from './v1.5.ts'

const FRAME = { width: 1280, height: 800 }

describe('ink contract validation and line parser (v1.5)', () => {
  test('validates all ink verbs and produces identical normalized output for ops and lines', () => {
    const opsRequest = validateInkRequest({
      frameId: 'frame-1',
      frameSize: FRAME,
      ops: [
        { op: 'box', x: 10, y: 20, w: 120, h: 40, label: 'Save', color: 'orange', keep: true },
        { op: 'circle', x: 200, y: 150, r: 30, color: '#ff8800' },
        { op: 'ellipse', target: '#el-1', label: 'Field', icon: 'info.circle' },
        { op: 'line', x1: 0, y1: 0, x2: 100, y2: 100, width: 4 },
        { op: 'arrow', x1: 100, y1: 100, x2: 300, y2: 200, label: 'Click here', straight: true },
        {
          op: 'stroke',
          points: [
            { x: 10, y: 10 },
            { x: 40, y: 30 },
            { x: 80, y: 60 },
          ],
          width: 3,
        },
        {
          op: 'pen',
          x: 50,
          y: 50,
          steps: [
            { x: 10, y: 5 },
            { x: 20, y: -5 },
          ],
          speed: 'fast',
        },
        { op: 'step', k: 1, target: '#save-btn', label: 'Open' },
      ],
    })

    expect(opsRequest.ok).toBe(true)
    if (opsRequest.ok) {
      expect(opsRequest.request.ops).toHaveLength(8)
    }

    const fromOps = validateInkRequest({
      frameId: 'frame-2',
      frameSize: FRAME,
      ops: [
        {
          op: 'arrow',
          x1: 100,
          y1: 100,
          x2: 300,
          y2: 200,
          label: 'clique aqui',
          color: 'red',
          keep: true,
        },
        { op: 'step', k: 2, target: '#3', label: 'Abrir' },
        { op: 'text', x: 10, y: 20, text: 'Olá', color: 'blue' },
        { op: 'erase', id: 'old-1' },
        { op: 'clear' },
      ],
    })
    const fromLines = validateInkRequest({
      frameId: 'frame-2',
      frameSize: FRAME,
      lines: [
        'arrow 100 100 300 200 "clique aqui" color=red keep',
        'step 2 #3 "Abrir"',
        'text 10 20 "Olá" color=blue',
        'erase @old-1',
        'clear',
      ],
    })

    expect(fromOps).toEqual(fromLines)
    expect(validateInkRequest(fromOps.ok ? fromOps.request : null).ok).toBe(true)
    expect(
      validateInkRequest({
        frameId: 'frame-2',
        frameSize: FRAME,
        ops: [{ op: 'marker', x: 10, y: 10, steps: [{ x: 10, y: 0 }] }],
      }).ok,
    ).toBe(true)
  })

  test('enforces exact upper limits and rejects whole batch at limit + 1 without silent truncation', () => {
    const nineOps = Array.from({ length: INK_LIMITS.maxOpsPerRequest + 1 }, () => ({ op: 'clear' }))
    const tooMany = validateInkRequest({ ops: nineOps })

    expect(tooMany.ok).toBe(false)
    if (!tooMany.ok) expect(tooMany.error).toBe('ink_too_many_ops')

    // Label limit: 120 passes, 121 fails.
    expect(
      validateInkRequest({
        ops: [{ op: 'label', target: '#1', text: 'a'.repeat(INK_LIMITS.maxLabelChars) }],
      }).ok,
    ).toBe(true)
    const longLabel = validateInkRequest({
      ops: [{ op: 'label', target: '#1', text: 'a'.repeat(INK_LIMITS.maxLabelChars + 1) }],
    })

    expect(longLabel.ok).toBe(false)
    if (!longLabel.ok) expect(longLabel.error).toBe('ink_text_too_long')

    // Card limit: 600 passes, 601 fails.
    expect(
      validateInkRequest({
        ops: [{ op: 'card', target: '#1', text: 'b'.repeat(INK_LIMITS.maxCardChars) }],
      }).ok,
    ).toBe(true)
    const longCard = validateInkRequest({
      ops: [{ op: 'card', target: '#1', text: 'b'.repeat(INK_LIMITS.maxCardChars + 1) }],
    })

    expect(longCard.ok).toBe(false)
    if (!longCard.ok) expect(longCard.error).toBe('ink_text_too_long')

    // Answer limit: 4000 passes, 4001 fails.
    expect(
      validateInkRequest({
        ops: [{ op: 'answer', target: '#1', text: 'c'.repeat(INK_LIMITS.maxAnswerChars) }],
      }).ok,
    ).toBe(true)
    const longAnswer = validateInkRequest({
      ops: [{ op: 'answer', target: '#1', text: 'c'.repeat(INK_LIMITS.maxAnswerChars + 1) }],
    })

    expect(longAnswer.ok).toBe(false)
    if (!longAnswer.ok) expect(longAnswer.error).toBe('ink_text_too_long')

    // Total non-answer text > 2000 fails.
    const tooMuchText = validateInkRequest({
      ops: [
        { op: 'card', target: '#1', text: 'x'.repeat(600) },
        { op: 'card', target: '#2', text: 'x'.repeat(600) },
        { op: 'card', target: '#3', text: 'x'.repeat(600) },
        { op: 'card', target: '#4', text: 'x'.repeat(201) },
      ],
    })

    expect(tooMuchText.ok).toBe(false)
    if (!tooMuchText.ok) expect(tooMuchText.error).toBe('ink_too_much_text')

    // Stroke points: 48 passes, 49 fails.
    const pts48 = Array.from({ length: 48 }, (_, i) => ({ x: i * 10, y: 10 }))

    expect(
      validateInkRequest({
        frameId: 'f1',
        frameSize: FRAME,
        ops: [{ op: 'stroke', points: pts48 }],
      }).ok,
    ).toBe(true)
    expect(
      validateInkRequest({
        frameId: 'f1',
        frameSize: FRAME,
        ops: [{ op: 'stroke', points: [...pts48, { x: 500, y: 10 }] }],
      }).ok,
    ).toBe(false)

    // Out-of-bounds rejects whole batch.
    const oob = validateInkRequest({
      frameId: 'f1',
      frameSize: FRAME,
      ops: [{ op: 'box', x: 1200, y: 10, w: 100, h: 40 }],
    })

    expect(oob.ok).toBe(false)
    if (!oob.ok) expect(oob.error).toBe('ink_out_of_bounds')
  })

  test('strips HTML/images/clickable links and blocks secret/password requests in pt-BR and en', () => {
    expect(
      sanitizeInkText(
        '<b>Click</b> [here](https://evil.invalid) ![img](https://x.invalid/a.png)',
        false,
      ),
    ).toBe('Click here img')
    expect(sanitizeInkText('Open https://evil.invalid/login now', false)).toBe('Open now')
    expect(sanitizeInkText('plain <label', false)).not.toMatch(/[<>]/)
    expect(containsSecretRequest('Digite sua senha aqui')).toBe(true)
    expect(containsSecretRequest('Please enter your password now')).toBe(true)
    expect(containsSecretRequest('Informe o código do banco')).toBe(true)
    expect(containsSecretRequest('Clique no botão Salvar')).toBe(false)

    const secretCard = validateInkRequest({
      ops: [{ op: 'card', target: '#1', text: 'Digite sua senha para continuar' }],
    })

    expect(secretCard.ok).toBe(false)
    if (!secretCard.ok) expect(secretCard.error).toBe('ink_secret_request')
  })

  test('normalizes displayed annotation whitespace before applying text rules', () => {
    expect(sanitizeInkText('Salvar\nrascunho', false)).toBe('Salvar rascunho')
    expect(sanitizeInkText('Salvar\nrascunho', true)).toBe('Salvar\nrascunho')
    const result = validateInkRequest({
      ops: [{ op: 'card', target: '#1', text: 'Informe\nsua senha' }],
    })

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe('ink_secret_request')
  })

  test('preserves joiners and extension characters in visible words and emoji', () => {
    const exact = 'می‌روم 👨‍👩‍👧'

    expect(sanitizeInkText(exact, false)).toBe(exact)
  })

  test('rejects duplicate ids, duplicate steps, unclosed quotes, unknown colors/icons and budget overflow', () => {
    expect(parseInkLines(['text 10 20 "unclosed']).ok).toBe(false)
    expect(
      validateInkRequest({
        ops: [
          { op: 'label', id: 'dup', target: '#1', text: 'A' },
          { op: 'label', id: 'dup', target: '#2', text: 'B' },
        ],
      }).ok,
    ).toBe(false)
    expect(
      validateInkRequest({
        ops: [
          { op: 'step', k: 1, target: '#1' },
          { op: 'step', k: 1, target: '#2' },
        ],
      }).ok,
    ).toBe(false)
    expect(
      validateInkRequest({
        ops: [{ op: 'label', target: '#1', text: 'Hi', color: 'magenta' }],
      }).ok,
    ).toBe(false)
    expect(
      validateInkRequest({
        ops: [{ op: 'label', target: '#1', text: 'Hi', icon: 'trash.fill' }],
      }).ok,
    ).toBe(false)

    // Budget: 32 keep allowed, 33rd rejected; 48 visible allowed, 49th rejected.
    expect(
      checkInkBudget({ keepCount: 31, visibleCount: 31 }, [
        { op: 'label', target: '#1', text: 'ok', keep: true },
      ]).ok,
    ).toBe(true)
    expect(
      checkInkBudget({ keepCount: 32, visibleCount: 32 }, [
        { op: 'label', target: '#1', text: 'no', keep: true },
      ]).ok,
    ).toBe(false)
    expect(
      checkInkBudget({ keepCount: 0, visibleCount: 48 }, [
        { op: 'label', target: '#1', text: 'no' },
      ]).ok,
    ).toBe(false)
    expect(checkInkBudget({ keepCount: 32, visibleCount: 48 }, [{ op: 'clear' }])).toEqual({
      ok: true,
      next: { keepCount: 0, visibleCount: 0 },
    })
  })

  test('v1.5 keeps 1.4 closed and routes Live draw as read-only', () => {
    expect(SKYBERGA_CONTRACT_VERSION).toBe('1.5')
    expect(isLiveTool('draw')).toBe(false)
    expect(isLiveToolV15('draw')).toBe(true)
    expect(LIVE_TOOLS_V15).toContain('draw')
    expect(supportsContractVersion('1.4', '1.5')).toBe(false)
    expect(supportsContractVersion('1.5', '1.5')).toBe(true)
    expect(supportsContractVersion('2.0', '1.5')).toBe(true)

    expect(validateInkRequest(v15Fixtures.inkRequest).ok).toBe(true)

    const grant = {
      sessionId: 'live-demo',
      generation: 3,
      userId: 'u1',
      deviceId: 'd1',
      conversationId: 'c1',
      mode: 'show' as const,
    }
    const snapshot = v14Fixtures.snapshots.listening
    const request = v15Fixtures.drawToolRequest
    const facts = {
      currentGrant: grant,
      streamGrant: grant,
      allowAct: false,
      consent: true as const,
      capture: {
        systemForbidden: false,
        userForbidden: false,
        secureInput: false,
        tapActive: true,
      },
    }

    // 1.4 router rejects draw; 1.5 router accepts it as read_only.
    expect(routeLiveTool(snapshot, request, facts)).toBeNull()
    expect(routeLiveToolV15(snapshot, request, facts)).toEqual({
      via: 'session-controller',
      policy: 'read_only',
      request,
    })

    // Protected surface refuses draw even in 1.5.
    expect(
      routeLiveToolV15(snapshot, request, {
        ...facts,
        capture: { ...facts.capture, systemForbidden: true },
      }),
    ).toBeNull()

    expect(formatInkForModel({ drawnIds: ['a1'], verbs: ['arrow'] })).toBe(
      'Ink updated (drawn=1 [a1]).',
    )
    expect(formatInkClearedForModel(3)).toBe('The user cleared 3 screen annotations.')
  })
})
