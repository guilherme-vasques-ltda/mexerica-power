// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// The H.264 the Mac's screen host sends must say it never reorders frames.
// Without that, a Mac's hardware decoder (the Desktop viewer's, in Chromium)
// holds every frame back, and noVNC, waiting for each one before it asks for
// the next, shows nothing: the blank tab of #2954. Builds the host's own
// Encoder on this Mac and reads the SPS it writes for a keyframe.

import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

const source = readFileSync(new URL('mac-screen-host.swift', import.meta.url), 'utf8')
/** The host's encoder section, as it ships. */
const encoder = source
  .slice(source.indexOf('// MARK: - Encoder'), source.indexOf('// MARK: - Input'))
  .replaceAll(/^nonisolated /gmu, '')

/** The host's Encoder, run once on a 320×200 grey frame: the keyframe's Annex B bytes. */
function encodeKeyframe() {
  const dir = mkdtempSync(path.join(tmpdir(), 'mac-screen-host-'))
  const program = path.join(dir, 'main.swift')

  writeFileSync(
    program,
    [
      'import CoreMedia',
      'import CoreVideo',
      'import Foundation',
      'import VideoToolbox',
      'func fail(_ message: String) -> Never { fatalError(message) }',
      ...source.split('\n').filter((line) => /^func be(16|32)/u.test(line)),
      encoder,
      'var image: CVPixelBuffer?',
      'CVPixelBufferCreate(nil, 320, 200, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,',
      '                    [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &image)',
      'CVPixelBufferLockBaseAddress(image!, [])',
      'for plane in 0..<2 { memset(CVPixelBufferGetBaseAddressOfPlane(image!, plane), 128,',
      '    CVPixelBufferGetBytesPerRowOfPlane(image!, plane) * CVPixelBufferGetHeightOfPlane(image!, plane)) }',
      'CVPixelBufferUnlockBaseAddress(image!, [])',
      'let done = DispatchSemaphore(value: 0)',
      'Encoder(width: 320, height: 200, bitrate: 6_000_000).encode(image!, at: .zero, keyframe: true) { data in',
      '    print((data ?? []).map { String(format: "%02x", $0) }.joined()); done.signal()',
      '}',
      'done.wait()',
    ].join('\n'),
  )
  execFileSync('xcrun', ['swiftc', '-o', path.join(dir, 'encode'), program], { stdio: 'inherit' })

  return Buffer.from(execFileSync(path.join(dir, 'encode'), { encoding: 'utf8' }).trim(), 'hex')
}

/** The SPS fields a decoder sizes its reorder buffer from (H.264 7.3.2.1.1 and E.1.1). */
function readSps(nal) {
  const raw = []

  for (let i = 1, zeros = 0; i < nal.length; i++) {
    if (zeros >= 2 && nal[i] === 3) {
      zeros = 0
      continue
    }
    raw.push(nal[i])
    zeros = nal[i] === 0 ? zeros + 1 : 0
  }
  let at = 0
  const bits = (n) => {
    let v = 0

    for (let k = 0; k < n; k++, at++) v = v * 2 + ((raw[at >> 3] >> (7 - (at & 7))) & 1)

    return v
  }
  const golomb = () => {
    let zeros = 0

    while (bits(1) === 0) zeros++

    return 2 ** zeros - 1 + bits(zeros)
  }
  const profile = bits(8)

  bits(16)
  golomb()
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(profile)) {
    if (golomb() === 3) bits(1)
    golomb()
    golomb()
    bits(1)
    assert.equal(bits(1), 0, 'no scaling matrices')
  }
  golomb()
  const order = golomb()

  if (order === 0) golomb()
  const references = golomb()

  bits(1)
  const width = (golomb() + 1) * 16
  const height = (golomb() + 1) * 16

  if (bits(1) === 0) bits(1)
  bits(1)
  if (bits(1)) for (let k = 0; k < 4; k++) golomb()
  if (!bits(1)) return { order, references, width, height }
  if (bits(1) && bits(8) === 255) bits(32)
  if (bits(1)) bits(1)
  if (bits(1)) {
    bits(4)
    if (bits(1)) bits(24)
  }
  if (bits(1)) (golomb(), golomb())
  if (bits(1)) (bits(32), bits(32), bits(1))
  assert.equal(bits(2), 0, 'no HRD parameters')
  bits(1)
  if (!bits(1)) return { order, references, width, height }
  bits(1)
  for (let k = 0; k < 4; k++) golomb()

  return { order, references, width, height, reorder: golomb(), buffering: golomb() }
}

test(
  'the screen host’s SPS says frames are never reordered',
  { skip: process.platform !== 'darwin' && 'VideoToolbox is macOS only', timeout: 120_000 },
  () => {
    const frame = encodeKeyframe()
    const units = []

    for (let i = 0; i + 4 < frame.length; i++) if (frame.readUInt32BE(i) === 1) units.push(i + 4)
    const sps = units.find((start) => (frame[start] & 0x1f) === 7)

    assert.notEqual(sps, undefined, 'a keyframe starts with its SPS')
    const fields = readSps(frame.subarray(sps, units.find((start) => start > sps) - 4))

    // Picture order count type 2 already means decode order is display order.
    if (fields.order !== 2) assert.equal(fields.reorder, 0, JSON.stringify(fields))
    assert.ok(fields.buffering === undefined || fields.buffering >= fields.references)
    // Nothing before the restriction moved: still a 320×200 picture (in 16-pixel macroblocks).
    assert.deepEqual([fields.width, fields.height], [320, 208])
  },
)

test(
  'the screen host survives an encoder released while its frames are in flight (#6876)',
  { skip: process.platform !== 'darwin' && 'VideoToolbox is macOS only', timeout: 180_000 },
  () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mac-screen-host-'))
    const program = path.join(dir, 'main.swift')

    // Like a viewer leaving, or swapping its encoder for a new size, mid-encode: each frame's
    // completion holds the owner, so the encoder often goes in its own output callback.
    writeFileSync(
      program,
      [
        'import CoreMedia',
        'import CoreVideo',
        'import Foundation',
        'import VideoToolbox',
        'func fail(_ message: String) -> Never { fatalError(message) }',
        ...source.split('\n').filter((line) => /^func be(16|32)/u.test(line)),
        encoder,
        'final class Owner: @unchecked Sendable { var encoder: Encoder? = Encoder(width: 640, height: 400, bitrate: 6_000_000) }',
        'var image: CVPixelBuffer?',
        'CVPixelBufferCreate(nil, 640, 400, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,',
        '                    [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &image)',
        'let frame = image!',
        'let all = DispatchGroup()',
        'for round in 0..<300 {',
        '    var owner: Owner? = Owner()',
        '    for k in 0..<3 {',
        '        all.enter()',
        '        owner!.encoder!.encode(frame, at: CMTime(value: Int64(k), timescale: 30), keyframe: k == 0) { [owner] _ in',
        '            _ = owner',
        '            all.leave()',
        '        }',
        '    }',
        '    if round % 2 == 1 { owner!.encoder = nil }',
        '    owner = nil',
        '}',
        // Every encode is answered: one left waiting would freeze a viewer's picture.
        'print(all.wait(timeout: .now() + 60) == .success ? "answered" : "waiting")',
      ].join('\n'),
    )
    execFileSync('xcrun', ['swiftc', '-O', '-o', path.join(dir, 'release'), program], {
      stdio: 'inherit',
    })
    const run = spawnSync(path.join(dir, 'release'), { encoding: 'utf8', timeout: 90_000 })

    assert.equal(
      run.signal,
      null,
      `the encoder crashed or hung (${String(run.signal)}): ${run.stderr}`,
    )
    assert.equal(run.stdout.trim(), 'answered')
  },
)

/**
 * The host's display lookup, as it ships, run against a display that is asleep for `asleep` lookups,
 * each taking `lookupMs`; lookup number `hangAt` never returns, not even when cancelled.
 */
function findDisplay(asleep, lookupMs = 0, hangAt = 0) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mac-screen-host-'))
  const program = path.join(dir, 'main.swift')

  writeFileSync(
    program,
    [
      'import Foundation',
      source.slice(source.indexOf('// MARK: - Display'), source.indexOf('// MARK: - Main')),
      'nonisolated(unsafe) var lookups = 0',
      'nonisolated(unsafe) var wakes = 0',
      `let found = try await awakeDisplay(wake: { wakes += 1 }, find: { lookups += 1; if lookups == ${String(hangAt)} { await withUnsafeContinuation { (_: UnsafeContinuation<Void, Never>) in } }; try await Task.sleep(nanoseconds: ${String(lookupMs)} * 1_000_000); return lookups > ${String(asleep)} ? "display" : nil })`,
      'print("\\(found ?? "none") \\(wakes) \\(lookups)")',
    ].join('\n'),
  )
  execFileSync('xcrun', ['swiftc', '-o', path.join(dir, 'find'), program], { stdio: 'inherit' })

  return execFileSync(path.join(dir, 'find'), { encoding: 'utf8' }).trim()
}

test(
  'the screen host wakes a sleeping display and waits for it (#4518)',
  { skip: process.platform !== 'darwin' && 'the host is macOS only', timeout: 120_000 },
  () => {
    // Asleep for the first two lookups: woken once, then shown.
    assert.equal(findDisplay(2), 'display 1 3')
    // Awake: shown at once, and nothing wakes a display that is on.
    assert.equal(findDisplay(0), 'display 0 1')
    // A Mac with no display at all gives up after five seconds by the clock, however slow each
    // lookup is: at 750 ms a round that is seven or eight lookups, where counting rounds made 21.
    const [found, wakes, lookups] = findDisplay(1000, 500).split(' ')

    assert.deepEqual([found, wakes], ['none', '1'])
    assert.ok(Number(lookups) >= 5 && Number(lookups) <= 10, `${lookups} lookups`)
  },
)

test(
  'the screen host gives up on a display lookup that never returns (#4568)',
  { skip: process.platform !== 'darwin' && 'the host is macOS only', timeout: 120_000 },
  () => {
    for (const [hangAt, expected] of [
      [1, 'none 0 1'],
      [2, 'none 1 2'],
    ]) {
      assert.equal(findDisplay(1000, 0, hangAt), expected)
    }
  },
)

/** What the host's permission checks, as they ship, say on a Mac that has granted only `granted`. */
function permissionFailure(granted, ownPermissions = false, grantOnRequest = false) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mac-screen-host-'))
  const program = path.join(dir, 'main.swift')

  writeFileSync(
    program,
    [
      'import Foundation',
      source.slice(source.indexOf('func fail('), source.indexOf('let arguments')),
      'let parentKey = "NUPHOS_MAC_SCREEN_PARENT"',
      `var screenAllowed = ${String(granted.includes('screen'))}`,
      'func CGPreflightScreenCaptureAccess() -> Bool { screenAllowed }',
      `@discardableResult func CGRequestScreenCaptureAccess() -> Bool { screenAllowed = ${String(grantOnRequest)}; return screenAllowed }`,
      'let kAXTrustedCheckOptionPrompt = Unmanaged.passUnretained("AXTrustedCheckOptionPrompt" as CFString)',
      `func AXIsProcessTrustedWithOptions(_ options: CFDictionary?) -> Bool { ${String(granted.includes('input'))} }`,
      source.slice(source.indexOf('let permissionHolder'), source.indexOf('// MARK: - Socket')),
    ].join('\n'),
  )
  execFileSync('xcrun', ['swiftc', '-o', path.join(dir, 'check'), program], { stdio: 'inherit' })

  const run = spawnSync(path.join(dir, 'check'), {
    encoding: 'utf8',
    env: ownPermissions ? { NUPHOS_MAC_SCREEN_PARENT: '1' } : {},
  })

  return { status: run.status, message: run.stderr.trim() }
}

test(
  'the screen host says where on this Mac to allow each permission it lacks',
  { skip: process.platform !== 'darwin' && 'the host is macOS only', timeout: 120_000 },
  () => {
    assert.deepEqual(permissionFailure([]), {
      status: 20,
      message:
        'mac-screen-host: Allow Screen Recording for Mexerica in System Settings > Privacy & Security > Screen & System Audio Recording.',
    })
    assert.deepEqual(permissionFailure(['screen']), {
      status: 21,
      message: 'mac-screen-host: Allow Accessibility under System Settings > Privacy & Security.',
    })
    assert.deepEqual(permissionFailure(['screen', 'input']), { status: 0, message: '' })
    assert.deepEqual(permissionFailure(['input'], false, true), { status: 0, message: '' })
    assert.deepEqual(permissionFailure([], true), {
      status: 20,
      message:
        'mac-screen-host: Allow Screen Recording for mac-screen-host in System Settings > Privacy & Security > Screen & System Audio Recording.',
    })
  },
)

test(
  'the whole mac-screen-host compiles and accepts the private PID protocol',
  { skip: process.platform !== 'darwin' && 'the host is macOS only', timeout: 120_000 },
  () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mac-pid-input-'))
    const binary = path.join(dir, 'mac-screen-host')

    try {
      execFileSync(
        'xcrun',
        [
          'swiftc',
          '-O',
          '-target',
          `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macosx14.0`,
          path.join(import.meta.dirname, 'mac-screen-host.swift'),
          '-o',
          binary,
        ],
        { stdio: 'inherit' },
      )
      const call = (operation, fields = {}) => {
        const child = spawn(binary, ['--pid-input'], { stdio: ['pipe', 'pipe', 'ignore'] })
        const response = new Promise((resolve, reject) => {
          let output = ''

          child.stdout.setEncoding('utf8').on('data', (chunk) => {
            output += chunk
          })
          child.on('error', reject)
          child.on('close', (code) => {
            if (code !== 0) reject(new Error(`mac-screen-host exited ${code}`))
            else resolve(JSON.parse(output))
          })
        })

        child.stdin.write(
          `${JSON.stringify({ version: 1, id: 'test', operation, deadline: Date.now() + 10000, ...fields })}\n`,
        )

        return response
      }

      return Promise.all([
        call('version').then((response) => assert.equal(response.ok, true)),
        call('identify', { pid: -1 }).then((response) =>
          assert.equal(response.code, 'INVALID_PID'),
        ),
        call('identify', { pid: 2147483647 }).then((response) =>
          assert.equal(response.code, 'PROCESS_NOT_FOUND'),
        ),
      ]).finally(() => rmSync(dir, { recursive: true, force: true }))
    } catch (error) {
      rmSync(dir, { recursive: true, force: true })
      throw error
    }
  },
)

test(
  'the shared keyboard event destinations keep balanced events and directional modifiers',
  { skip: process.platform !== 'darwin' && 'CoreGraphics is macOS only', timeout: 120_000 },
  () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mac-keyboard-'))
    const program = path.join(dir, 'main.swift')
    const binary = path.join(dir, 'check')

    try {
      writeFileSync(
        program,
        [
          'import AppKit',
          source.slice(
            source.indexOf('// MARK: - Input'),
            source.indexOf('// MARK: - A fitted window'),
          ),
          source.slice(
            source.indexOf('private struct PidRequest:'),
            source.indexOf('private struct PidTarget:'),
          ),
          source.slice(
            source.indexOf('private struct PidKeyboard'),
            source.indexOf('private final class PidFocus'),
          ),
          `
        func check() {
            let keyboard = PidKeyboard()
            let flags = ["command", "control", "option", "shift"]
            let shortcut = keyboard.shortcut("a", flags)!
            precondition(shortcut.map { $0.type } == [
                .flagsChanged, .flagsChanged, .flagsChanged, .flagsChanged,
                .keyDown, .keyUp, .flagsChanged, .flagsChanged, .flagsChanged, .flagsChanged,
            ])
            let all: CGEventFlags = [.maskCommand, .maskControl, .maskAlternate, .maskShift]
            precondition(shortcut[4].flags == all && shortcut[5].flags == all)
            precondition(shortcut.last!.flags.isEmpty)
            let unicode = keyboard.pair(0, text: "e\\u{301}")!
            precondition(unicode.map { $0.type } == [.keyDown, .keyUp])
            let text = PidRequest.Action(kind: "text", text: "a \\t\\n\\r\\u{7}\\u{a0}b", key: nil, modifiers: nil)
            let batches = keyboard.batches(text)!
            precondition(batches.map { $0.recheckFocus } == [false, true, true, true, true, true, true, false])
            precondition(batches.allSatisfy { $0.events.map { $0.type } == [.keyDown, .keyUp] })
            var pids: [pid_t?] = []
            for event in shortcut + unicode {
                KeyboardDestination.process(42).deliver(event) { _, pid in pids.append(pid) }
            }
            precondition(pids.count == 12 && pids.allSatisfy { $0 == 42 })
            KeyboardDestination.global.deliver(unicode[0]) { _, pid in precondition(pid == nil) }
            precondition(keyboard.shortcut("unknown", flags) == nil)
        }
        check()
        `,
        ].join('\n'),
      )
      execFileSync('xcrun', ['swiftc', '-o', binary, program], { stdio: 'inherit' })
      execFileSync(binary, { stdio: 'inherit' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

/** Runs `lines` after the host's cursor and round trip helpers, as they ship; what it prints. */
function runViewerHelpers(lines, env = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mac-screen-host-'))
  const program = path.join(dir, 'main.swift')

  writeFileSync(
    program,
    [
      'import AppKit',
      ...source.split('\n').filter((line) => /^func be(16|32)/u.test(line)),
      source.slice(
        source.indexOf('// MARK: - One viewer'),
        source.indexOf('nonisolated final class Viewer'),
      ),
      ...lines,
    ].join('\n'),
  )
  execFileSync('xcrun', ['swiftc', '-o', path.join(dir, 'helpers'), program], { stdio: 'inherit' })

  return execFileSync(path.join(dir, 'helpers'), {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).trim()
}

test(
  'the screen host sends the Mac cursor as a Cursor pseudo-encoding update the viewers read',
  { skip: process.platform !== 'darwin' && 'the host is macOS only', timeout: 120_000 },
  () => {
    const update = Buffer.from(
      runViewerHelpers([
        'print((currentCursor() ?? []).map { String(format: "%02x", $0) }.joined())',
      ]),
      'hex',
    )
    // FramebufferUpdate, one rectangle, encoding -239: x and y are the hotspot.
    assert.deepEqual([...update.subarray(0, 4)], [0, 0, 0, 1])
    const [x, y, w, h] = [4, 6, 8, 10].map((at) => update.readUInt16BE(at))

    assert.equal(update.readInt32BE(12), -239)
    assert.ok(w > 0 && h > 0 && x < w && y < h, `${w}×${h} at ${x},${y}`)
    // Four bytes a pixel (blue, green, red, unused), then a mask a bit a pixel, rows whole bytes.
    assert.equal(update.length, 16 + w * h * 4 + Math.ceil(w / 8) * h)
    const mask = update.subarray(16 + w * h * 4)

    assert.ok(
      mask.some((byte) => byte !== 0),
      'some of the cursor is drawn',
    )
    assert.ok(update.subarray(16, 16 + w * h * 4).every((byte, i) => i % 4 !== 3 || byte === 0))
  },
)

test(
  'the shortest round trip forgets a route after 10 to 20 seconds, or after a quiet spell',
  { skip: process.platform !== 'darwin' && 'the host is macOS only', timeout: 120_000 },
  () => {
    const trips = runViewerHelpers([
      'var shortest = Shortest()',
      'var seen: [String] = [shortest.value.map { "\\($0)" } ?? "none"]',
      'for (trip, at) in [(0.2, 1.0), (0.1, 2.0), (0.3, 5.0)] { shortest.add(trip, at: at) }',
      'seen.append("\\(shortest.value!)")',
      // A longer route from 12 s: the old minimum still counts until its window is gone.
      'for at in stride(from: 12.0, through: 30.0, by: 1.0) { shortest.add(0.4, at: at); if [12.0, 30.0].contains(at) { seen.append("\\(shortest.value!)") } }',
      // After a quiet spell longer than both windows, an old minimum no longer counts.
      'var quiet = Shortest(); quiet.add(0.1, at: 1); quiet.add(0.4, at: 40); seen.append("\\(quiet.value!)")',
      'print(seen.joined(separator: " "))',
    ])

    assert.equal(trips, 'none 0.1 0.1 0.4 0.4')
  },
)

test('MEXERICA_SCREEN_CLASSIC keeps the bit rate fixed and the cursor in the picture', () => {
  const reads = source.match(/environment\["MEXERICA_SCREEN_CLASSIC"\]/gu) ?? []

  assert.equal(reads.length, 1, 'read once')
  assert.match(source, /drawsCursor = !classicScreen && encodings\.contains\(-239\)/u)
  assert.match(source, /guard !classicScreen, !frame\.key, let floor = shortest\.value else/u)
})

test(
  'MEXERICA_SCREEN_CLASSIC is on only when set to 1',
  { skip: process.platform !== 'darwin' && 'the host is macOS only', timeout: 120_000 },
  () => {
    const read = (value) =>
      runViewerHelpers(['print(classicScreen)'], { MEXERICA_SCREEN_CLASSIC: value })

    assert.equal(read('1'), 'true')
    assert.equal(read('0'), 'false')
    assert.equal(read(''), 'false')
  },
)
