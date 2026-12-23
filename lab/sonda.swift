// Runs the same on-device recognizer over spoken files and prints everything it answered.
import AVFoundation
import Foundation
import Speech

struct Case: Decodable { let id: String; let file: String; let locale: String; let hints: [String]; let speed: Double; let model: Bool? }
let out = FileHandle.standardOutput
func say(_ o: [String: Any]) { var d = try! JSONSerialization.data(withJSONObject: o); d.append(10); out.write(d) }
var lm: SFSpeechLanguageModel.Configuration?

func prepare() async {
    let locale = Locale(identifier: "pt-BR")
    let phonemes = SFCustomLanguageModelData.supportedPhonemes(locale: locale)
    say(["fonemas": phonemes])
    do {
        let said = ["s k a j b E R g a", "i s k a j b E R g a", "i s k i b E R g a", "s k i b E R g a"]
        let data = SFCustomLanguageModelData(locale: locale, identifier: "computer.mexerica.nome", version: "1") {
            SFCustomLanguageModelData.CustomPronunciation(grapheme: "Skyberga", phonemes: said)
            SFCustomLanguageModelData.PhraseCount(phrase: "Skyberga", count: 100)
            SFCustomLanguageModelData.PhraseCount(phrase: "Skyberga abre", count: 50)
        }
        let dir = FileManager.default.temporaryDirectory
        let asset = dir.appendingPathComponent("nome.bin")
        try await data.export(to: asset)
        let config = SFSpeechLanguageModel.Configuration(languageModel: dir.appendingPathComponent("nome.lm"), vocabulary: dir.appendingPathComponent("nome.vocab"))
        let t = Date()
        try await SFSpeechLanguageModel.prepareCustomLanguageModel(for: asset, clientIdentifier: "computer.mexerica.nome", configuration: config)
        say(["modelo": "ok", "s": Date().timeIntervalSince(t)])
        lm = config
    } catch { say(["modelo": String(describing: error)]) }
}

func run(_ c: Case, _ recognizer: SFSpeechRecognizer) {
    guard let file = try? AVAudioFile(forReading: URL(fileURLWithPath: c.file)) else { return say(["id": c.id, "erro": "arquivo"]) }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.requiresOnDeviceRecognition = true
    request.addsPunctuation = false
    request.contextualStrings = c.hints
    if c.model == true { guard let lm else { return say(["id": c.id, "erro": "sem modelo"]) }; request.customizedLanguageModel = lm }
    let start = Date()
    var log: [[Any]] = []
    let done = DispatchSemaphore(value: 0)
    var over = false
    let lock = NSLock()
    let task = recognizer.recognitionTask(with: request) { r, e in
        lock.lock(); defer { lock.unlock() }
        if over { return }
        let t = Int(Date().timeIntervalSince(start) * 1000)
        if let r {
            var row: [Any] = [t, r.bestTranscription.formattedString, r.isFinal ? "final" : ""]
            if let m = r.speechRecognitionMetadata { row.append("meta \(Int(m.speechStartTimestamp * 1000))+\(Int(m.speechDuration * 1000))") }
            if r.isFinal || r.speechRecognitionMetadata != nil { row.append(r.transcriptions.dropFirst().prefix(5).map(\.formattedString)) }
            log.append(row)
            if r.isFinal { over = true; done.signal() }
        }
        if let e { log.append([t, "erro " + (e as NSError).domain + " " + String((e as NSError).code)]); if !over { over = true; done.signal() } }
    }
    let format = file.processingFormat
    var fed = 0.0
    func feed(_ b: AVAudioPCMBuffer) {
        request.append(b)
        fed += Double(b.frameLength) / format.sampleRate
        let ahead = fed / c.speed - Date().timeIntervalSince(start)
        if ahead > 0 { Thread.sleep(forTimeInterval: ahead) }
    }
    func quiet(_ seconds: Double) {
        for _ in 0..<Int(seconds * 10) {
            let n = AVAudioFrameCount(format.sampleRate / 10)
            let b = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: n)!; b.frameLength = n
            for ch in 0..<Int(format.channelCount) { memset(b.floatChannelData![ch], 0, Int(n) * 4) }
            feed(b)
        }
    }
    quiet(0.4)
    while true {
        let b = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 1024)!
        guard (try? file.read(into: b)) != nil, b.frameLength > 0 else { break }
        feed(b)
    }
    quiet(1.5)
    request.endAudio()
    if done.wait(timeout: .now() + 6) == .timedOut { lock.lock(); over = true; log.append([Int(Date().timeIntervalSince(start) * 1000), "sem final"]); lock.unlock(); task.cancel() }
    say(["id": c.id, "ms": Int(Date().timeIntervalSince(start) * 1000), "log": log])
}

let cases = try JSONDecoder().decode([Case].self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
say(["fala": SFSpeechRecognizer.authorizationStatus().rawValue, "casos": cases.count])
Thread {
    let ready = DispatchSemaphore(value: 0)
    if cases.contains(where: { $0.model == true }) { Task { await prepare(); ready.signal() }; ready.wait() }
    var kept: [String: SFSpeechRecognizer] = [:]
    for c in cases {
        if kept[c.locale] == nil {
            let r = SFSpeechRecognizer(locale: Locale(identifier: c.locale))!
            let q = OperationQueue(); q.maxConcurrentOperationCount = 1; r.queue = q
            kept[c.locale] = r
        }
        run(c, kept[c.locale]!)
    }
    say(["fim": true])
    exit(0)
}.start()
RunLoop.main.run()
