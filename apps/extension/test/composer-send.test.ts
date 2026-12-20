import { describe, expect, it } from 'bun:test'

import { composerKeyAction, readComposerSendKeyMode } from '../src/mexerica/composer-send'

const enter = {
  key: 'Enter',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  defaultPrevented: false,
  keyCode: 13,
  repeat: false,
}

describe('composer keyboard', () => {
  it('defaults to Enter and leaves Shift+Enter native', () => {
    const mode = readComposerSendKeyMode(undefined)

    expect(readComposerSendKeyMode('corrupt')).toBe(mode)
    expect(composerKeyAction(enter, mode, false, false)).toBe('send')
    expect(composerKeyAction({ ...enter, shiftKey: true }, mode, false, false)).toBe('native')
  })

  it('respects the platform modifier and never stops the running reply in multiline mode', () => {
    const mode = readComposerSendKeyMode('enter-for-newline')

    expect(composerKeyAction(enter, mode, true, false)).toBe('native')
    expect(composerKeyAction({ ...enter, metaKey: true }, mode, true, false)).toBe('send')
    expect(composerKeyAction({ ...enter, ctrlKey: true }, mode, true, false)).toBe('native')
    expect(composerKeyAction({ ...enter, ctrlKey: true }, mode, false, false)).toBe('send')
    expect(composerKeyAction({ ...enter, ctrlKey: true }, mode, false, true)).toBe('consume')
    expect(composerKeyAction({ ...enter, metaKey: true }, mode, false, false)).toBe('native')
    expect(composerKeyAction({ ...enter, ctrlKey: true, altKey: true }, mode, false, false)).toBe(
      'native',
    )
  })

  it('ignores composition, other controls and repeats', () => {
    const mode = readComposerSendKeyMode('enter-for-newline')
    const send = { ...enter, ctrlKey: true }

    expect(composerKeyAction({ ...send, isComposing: true }, mode, false, false)).toBe('native')
    expect(composerKeyAction({ ...send, keyCode: 229 }, mode, false, false)).toBe('native')
    expect(composerKeyAction({ ...send, defaultPrevented: true }, mode, false, false)).toBe(
      'native',
    )
    expect(composerKeyAction({ ...send, repeat: true }, mode, false, false)).toBe('consume')
  })
})
