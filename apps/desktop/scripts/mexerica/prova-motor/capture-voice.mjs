import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const file = 'apps/desktop/local-runtime/skyberga-voice.swift'
if (!existsSync(file)) process.exit(0)
const source = readFileSync(file, 'utf8')
const anchor = '    try? FileHandle.standardOutput.write(contentsOf: data)'
if (source.split(anchor).length !== 2) throw new Error('Speech capture site changed')
const fixture = `
    if let folder = ProcessInfo.processInfo.environment["DRAW_PROOF_INK_DIR"],
       let kind = object["type"] as? String, ["start", "end", "cancelled", "error"].contains(kind) {
        let detail = ["event": kind, "part": object["part"] as? Int ?? -1,
                      "at": Int(Date().timeIntervalSince1970 * 1000)] as [String: Any]
        let file = URL(fileURLWithPath: folder).appendingPathComponent("voice-events.jsonl")
        if !FileManager.default.fileExists(atPath: file.path) {
            FileManager.default.createFile(atPath: file.path, contents: nil)
        }
        if let handle = try? FileHandle(forWritingTo: file),
           var line = try? JSONSerialization.data(withJSONObject: detail) {
            line.append(10)
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: line)
            try? handle.close()
        }
    }
`
writeFileSync(file, source.replace(anchor, fixture + anchor))

const main = 'apps/desktop/electron/main/mexerica/skyberga/voice/speech.ts'
const wiring = readFileSync(main, 'utf8')
const before = '      if (off() || !parts.length) return null'
if (wiring.split(before).length !== 2) throw new Error('Speech start site changed')
const tag = '      const folder = process.env.DRAW_PROOF_INK_DIR'
writeFileSync(
  main,
  "import { appendFileSync as proofAppend } from 'node:fs'\n" +
    wiring.replace(
      before,
      `${tag}
      if (folder) proofAppend(folder + '/voice-events.jsonl', JSON.stringify({ event: off() ? 'request_off' : 'request_on', part: parts.length, at: Date.now() }) + '\\n')
${before}`,
    ),
)
