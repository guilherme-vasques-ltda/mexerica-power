# Lab only: writes what each request heard, and when, next to what the recognizer wrote.
import sys
s=open(sys.argv[1]).read()
def r(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a); s=s.replace(a,b)
r("private final class Intake: @unchecked Sendable {\n    private let lock = NSLock()","""private let started = ProcessInfo.processInfo.systemUptime
private let notes: FileHandle = { let p = ProcessInfo.processInfo.environment["NOTAS"] ?? "/dev/null"; FileManager.default.createFile(atPath: p, contents: nil); return FileHandle(forWritingAtPath: p)! }()
private let notesQueue = DispatchQueue(label: "notes")
private func note(_ s: String) { let t = ProcessInfo.processInfo.systemUptime - started; notesQueue.async { notes.write(Data((String(format: "%.3f ", t) + s + "\\n").utf8)) } }
private final class Intake: @unchecked Sendable {
    private var at = 0.0
    private func gives(_ b: AVAudioPCMBuffer) {
        var sum: Float = 0; let p = b.floatChannelData![0]; for i in 0..<Int(b.frameLength) { sum += p[i] * p[i] }
        note(String(format: "S %.3f %.1f", at, 10 * log10(Double(sum / Float(max(1, b.frameLength))) + 1e-12))); at += Self.length(b)
    }
    private let lock = NSLock()""")
r("        pieces.begin()\n        if next","        at = 0; note(next == nil ? \"FECHA\" : \"ABRE\")\n        pieces.begin()\n        if next")
r("        pieces.read(buffer)\n        request?","        gives(buffer)\n        pieces.read(buffer)\n        request?")
r("            let closes = result?.speechRecognitionMetadata != nil","""            let closes = result?.speechRecognitionMetadata != nil
            if let result { let m = result.speechRecognitionMetadata; note("T \\(current) \\(result.isFinal) " + result.bestTranscription.segments.map { String(format: "%@@%.2f+%.2f/%.2f", $0.substring, $0.timestamp, $0.duration, $0.confidence) }.joined(separator: " ") + (m.map { String(format: " META %.2f %.2f", $0.speechStartTimestamp, $0.speechDuration) } ?? "")); if result.isFinal { note("OUTRAS " + result.transcriptions.dropFirst().map(\\.formattedString).joined(separator: " | ")) } } else { note("ERRO \\(current) \\(error.map { String(describing: $0) } ?? "")".replacingOccurrences(of: "\\n", with: " ")) }""")
r("        return teller.most >= voiceAtLeast","        note(String(format: \"VOZ %.3f %.2f\", teller.most, Double(audio.count) / rate))\n        return teller.most >= voiceAtLeast")
r("        if pitch(audio, rate: rate) >= pitchAtLeast { return true }","        let tom = pitch(audio, rate: rate); note(String(format: \"TOM %.2f %.2f\", tom, Double(audio.count) / rate)); if tom >= pitchAtLeast { return true }")
r("        let alone = sounds.alone","        note(\"SONS \" + sounds.all.map { String(format: \"%.2f-%.2f%@\", $0.start, $0.end, $0.short ? \"*\" : \"\") }.joined(separator: \" \"))\n        let alone = sounds.alone")
open(sys.argv[2],'w').write(s)
