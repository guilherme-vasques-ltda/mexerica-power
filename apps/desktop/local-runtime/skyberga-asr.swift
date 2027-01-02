// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// On-device Apple Speech recognition helper for Skyberga local voice on macOS.
// Audio stays strictly in memory (`requiresOnDeviceRecognition = true`); never writes to disk.
//
// One line of JSON per message. In: start, hurry (`text` is already a whole command),
// forget (throw away what was heard, with the microphone left open), level (`on`: tell the volume), stop
// (keep what was said) and cancel. Out: ready (the
// microphone is open), partial, final (`cut` when it went past the longest request or its last words
// may be missing), level, end (nothing more will come) and error.
import AVFoundation
import Carbon
import Foundation
import Speech

private let output = FileHandle.standardOutput
private let outQueue = DispatchQueue(label: "mexerica.skyberga.asr.output")

private func emit(_ object: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: object) else { return }
    data.append(10)
    outQueue.sync { try? output.write(contentsOf: data) }
}

private func languageOf(_ identifier: String) -> String {
    let parts = identifier.replacingOccurrences(of: "_", with: "-").split(separator: "-")
    return parts.first.map { $0.lowercased() } ?? ""
}

/// The dialects this Mac offers for the app's language, the one asked for first and then the one of
/// this Mac's region. Chinese keeps its exact dialect: the two are not written the same way.
private func dialects(for requested: String, supported: [String], region: String?) -> [String] {
    let wanted = requested.trimmingCharacters(in: .whitespacesAndNewlines)
        .replacingOccurrences(of: "_", with: "-")
    let all = supported.map { $0.replacingOccurrences(of: "_", with: "-") }.sorted()
    let exact = all.filter { $0.caseInsensitiveCompare(wanted) == .orderedSame }
    if languageOf(wanted) == "zh" { return exact }
    let same = all.filter { languageOf($0) == languageOf(wanted) && !exact.contains($0) }
    let here = same.filter { id in region.map { id.hasSuffix("-" + $0) } ?? false }
    let home = same.filter { id in
        !here.contains(id) && (id == "en-US" || id.uppercased().hasSuffix("-" + languageOf(id).uppercased()))
    }
    return exact + here + home + same.filter { !here.contains($0) && !home.contains($0) }
}

/// Silence after the last new word that closes one request, with the microphone left open.
private let utteranceGap: TimeInterval = 1.5
/// The same, when what was heard is already a whole command, such as "scroll down".
private let commandGap: TimeInterval = 0.6
/// A whole command closes this soon after its last sound, when the room is quiet enough to tell.
private let commandHush: TimeInterval = 0.35
/// New words this long after the last sound mean that the ear missed them: then only the words count.
private let earMisses: TimeInterval = 1
/// With no words and no sound for this long, the recognizer rests until the next sound.
private let restAfter: TimeInterval = 2
/// What is kept of the sound before the one that wakes the recognizer, so no word loses its start.
private let beforeSound: TimeInterval = 0.6
/// The longest one request goes on. What goes past it is marked as cut, and nobody acts on half of it.
private let requestAtMost: TimeInterval = 15
/// A take that is being closed never waits longer than this for its last words.
private let finishWait: TimeInterval = 2
/// The most audio that waits in memory for the next request.
private let heldAtMost: TimeInterval = 4
/// Without the taught name by then, the microphone opens with the name only as a hint.
private let nameWait: TimeInterval = 5

/// The request audio goes into. The audio thread reads it; the main queue changes it. What is said
/// while one request closes waits in memory for the next one, so no word falls between the two.
private let started = ProcessInfo.processInfo.systemUptime
private let notes: FileHandle = { let p = ProcessInfo.processInfo.environment["NOTAS"] ?? "/dev/null"; FileManager.default.createFile(atPath: p, contents: nil); return FileHandle(forWritingAtPath: p)! }()
private let notesQueue = DispatchQueue(label: "notes")
private func note(_ s: String) { let t = ProcessInfo.processInfo.systemUptime - started; notesQueue.async { notes.write(Data((String(format: "%.3f ", t) + s + "\n").utf8)) } }
private final class Intake: @unchecked Sendable {
    private var at = 0.0
    private func gives(_ b: AVAudioPCMBuffer) {
        var sum: Float = 0; let p = b.floatChannelData![0]; for i in 0..<Int(b.frameLength) { sum += p[i] * p[i] }
        note(String(format: "S %.3f %.1f", at, 10 * log10(Double(sum / Float(max(1, b.frameLength))) + 1e-12))); at += Self.length(b)
    }
    private let lock = NSLock()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var holding = false
    private var held: [AVAudioPCMBuffer] = []
    private var heldFor: TimeInterval = 0
    private var keep = heldAtMost

    func set(_ next: SFSpeechAudioBufferRecognitionRequest?) {
        lock.lock()
        defer { lock.unlock() }
        request = next
        at = 0; note(next == nil ? "FECHA" : "ABRE")
        if let next { held.forEach(gives); held.forEach(next.append) }
        release()
    }

    func hold(atMost: TimeInterval = heldAtMost) {
        lock.lock()
        request = nil
        holding = true
        keep = atMost
        lock.unlock()
    }

    /// The recognizer is on its way: from now on nothing that waits is thrown away.
    func keepAll() {
        lock.lock()
        keep = heldAtMost
        lock.unlock()
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        lock.lock()
        defer { lock.unlock() }
        if let request { gives(buffer); return request.append(buffer) }
        guard holding else { return }
        held.append(buffer)
        heldFor += Self.length(buffer)
        while heldFor > keep, held.count > 1 { heldFor -= Self.length(held.removeFirst()) }
    }

    private func release() {
        holding = false
        held = []
        heldFor = 0
    }

    private static func length(_ buffer: AVAudioPCMBuffer) -> TimeInterval {
        Double(buffer.frameLength) / buffer.format.sampleRate
    }
}

/// How loud the person is, 20 times a second at most, for the screen to follow. Silent while the
/// microphone only waits for the name, so waiting costs nothing more.
private final class Meter: @unchecked Sendable {
    private let lock = NSLock()
    private var on = false
    private var last: TimeInterval = 0

    func set(_ next: Bool) {
        lock.lock()
        on = next
        lock.unlock()
    }

    func read(_ buffer: AVAudioPCMBuffer) {
        let now = ProcessInfo.processInfo.systemUptime
        lock.lock()
        let due = on && now - last >= 0.05
        if due { last = now }
        lock.unlock()
        guard due, buffer.frameLength > 0, let samples = buffer.floatChannelData?[0] else { return }
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += samples[i] * samples[i] }
        emit(["type": "level", "rms": Double((sum / Float(buffer.frameLength)).squareRoot())])
    }
}

/// Tells sound from the quiet of this room. The quiet is learned: it falls at once to what is softer
/// and rises slowly, so a fan is quiet after a while. Any doubt counts as sound.
private struct Quiet {
    private var floor: Double?
    private static let above = 5.0
    private static let risesBy = 3.0
    /// Softer than this is silence in any room, as with a muted microphone.
    private static let nothing = -75.0
    /// Above this the room is loud, and a voice may not stand out from it: the ear is not enough.
    private static let loud = -45.0
    /// A voice this far above the quiet does not get lost in it between one word and the next.
    private static let clear = 15.0
    private var loudest = -Double.infinity

    var calm: Bool { (floor ?? 0) < Self.loud }
    var standsOut: Bool { loudest > max(floor ?? 0, Self.nothing) + Self.clear }

    /// Somebody else may talk next: how loud the one before was says nothing about them.
    mutating func forgetVoice(now level: Double = -.infinity) { loudest = level }

    mutating func sounds(_ level: Double, for seconds: TimeInterval) -> Bool {
        let before = max(floor ?? level, Self.nothing)
        floor = level < before ? level : min(level, before + Self.risesBy * seconds)
        loudest = max(loudest, level)
        return level > Self.nothing && level > before + Self.above
    }
}

/// When the microphone last heard a sound. The audio thread writes it; the main queue reads it.
private final class Ear: @unchecked Sendable {
    private let lock = NSLock()
    private var quiet = Quiet()
    private var last = DispatchTime.now()
    private var resting = false
    /// There was a sound that no request answered for yet.
    private var owed = false

    /// True once, for the sound that ends the rest.
    func hears(_ buffer: AVAudioPCMBuffer) -> Bool {
        guard buffer.frameLength > 0, let samples = buffer.floatChannelData?[0] else { return false }
        var sum: Float = 0
        for i in 0..<Int(buffer.frameLength) { sum += samples[i] * samples[i] }
        let level = 10 * log10(Double(sum / Float(buffer.frameLength)) + 1e-12)
        lock.lock()
        defer { lock.unlock() }
        guard quiet.sounds(level, for: Double(buffer.frameLength) / buffer.format.sampleRate) else { return false }
        if last + earMisses < .now() { quiet.forgetVoice(now: level) }
        last = .now()
        owed = true
        defer { resting = false }
        return resting
    }

    /// Whether a sound waits for an answer. From now on, only the sounds still to come do.
    func settleSound() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        defer { owed = false }
        return owed
    }

    var lastSound: DispatchTime {
        lock.lock()
        defer { lock.unlock() }
        return last
    }

    var calm: Bool {
        lock.lock()
        defer { lock.unlock() }
        return quiet.calm
    }

    /// The silence after this request can be told by the sound, and not only by the words.
    var tells: Bool {
        lock.lock()
        defer { lock.unlock() }
        return quiet.standsOut && last + earMisses > .now()
    }

    func nextRequest() {
        lock.lock()
        quiet.forgetVoice()
        lock.unlock()
    }

    /// False when a sound came meanwhile, so none is lost between deciding to rest and resting.
    func rest(since: DispatchTime) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard last == since else { return false }
        resting = true
        return true
    }

    func wake() {
        lock.lock()
        resting = false
        last = .now()
        lock.unlock()
    }
}

/// What one request heard. After a pause the recognizer starts its text again from nothing, right
/// after an answer that carries metadata: what came before the pause is kept here.
private struct Heard {
    private var closed = ""
    private(set) var text = ""
    /// Whether the recognizer finished with everything it heard so far.
    var whole: Bool { text == closed }

    mutating func take(_ next: String, closes: Bool) {
        guard !next.isEmpty else { return }
        text = closed.isEmpty || next.hasPrefix(closed) ? next : closed + " " + next
        if closes { closed = text }
    }
}

/// How people in Brazil say the wake word, in the phonemes Apple's recognizer takes. A made-up name
/// is written as other words without this.
private let brazilianName = [
    "i s k a j b \"E h g 6", "s k a j b \"E h g 6", "e s k a j b \"E h g 6",
    "i s k i b \"E h g 6", "s k i b \"E h g 6", "i s k a j b \"E 4 g 6", "s k i b \"E 4 g 6",
]
private let brazilianShortName = ["b \"E h g 6", "b \"E 4 g 6"]
/// What the person may call, besides the name itself.
private let brazilianCalls = ["Berga", "Ei Berga", "Hey Berga"]
/// How requests start, so the name is expected right before them.
private let brazilianRequests = [
    "abre", "abra", "rola", "pausar", "para", "explica", "me ajuda", "que", "qual", "procura",
    "clica", "escreve", "mostra", "fecha", "volta",
]

/// Teaches this Mac's recognizer the wake word. Only the name and the words above are written to
/// disk, never anything said; macOS keeps the result, so the next time is quick.
private func nameModel(_ name: String) async -> SFSpeechLanguageModel.Configuration? {
    let locale = Locale(identifier: "pt-BR")
    guard name.caseInsensitiveCompare("Skyberga") == .orderedSame,
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
    else { return nil }
    let dir = caches.appendingPathComponent("computer.mexerica.skyberga-asr", isDirectory: true)
    let asset = dir.appendingPathComponent("name.bin")
    let config = SFSpeechLanguageModel.Configuration(
        languageModel: dir.appendingPathComponent("name.lm"),
        vocabulary: dir.appendingPathComponent("name.vocab"))
    let data = SFCustomLanguageModelData(
        locale: locale, identifier: "computer.mexerica.skyberga", version: "2"
    ) {
        SFCustomLanguageModelData.CustomPronunciation(grapheme: name, phonemes: brazilianName)
        SFCustomLanguageModelData.CustomPronunciation(grapheme: "Berga", phonemes: brazilianShortName)
    }
    for call in [name] + brazilianCalls {
        data.insert(phraseCount: .init(phrase: call, count: 100))
        for request in brazilianRequests {
            data.insert(phraseCount: .init(phrase: call + " " + request, count: 100))
        }
    }
    do {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try await data.export(to: asset)
        try await SFSpeechLanguageModel.prepareCustomLanguageModel(
            for: asset, clientIdentifier: "computer.mexerica.skyberga", configuration: config)
        return config
    } catch {
        return nil
    }
}

/// Everything here runs on the main queue, except the audio tap.
private final class LocalAsrHost: @unchecked Sendable {
    private let audioEngine = AVAudioEngine()
    private let intake = Intake()
    private let meter = Meter()
    private let ear = Ear()
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var open = false
    private var continuous = false
    private var hints: [String] = []
    /// Tells a late answer of an earlier request from the one being listened to.
    private var turn = 0
    private var heard = Heard()
    /// When the first word of this request came.
    private var began: DispatchTime?
    private var cut = false
    private var model: SFSpeechLanguageModel.Configuration?
    private var gap: DispatchWorkItem?
    private var failures = 0
    private var resting = false

    func start(localeId: String, continuous: Bool, ask: Bool, hints: [String]) {
        cancel()
        guard !IsSecureEventInputEnabled() else { return fail("voice_unavailable") }
        self.continuous = continuous
        self.hints = hints
        turn += 1
        let started = turn
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized:
            choose(localeId)
        case .notDetermined where ask:
            SFSpeechRecognizer.requestAuthorization { status in
                DispatchQueue.main.async {
                    guard self.turn == started else { return }
                    if status == .authorized { self.choose(localeId) } else { fail("voice_permission_denied") }
                }
            }
        default:
            fail("voice_permission_denied")
        }
    }

    private func choose(_ localeId: String) {
        let supported = SFSpeechRecognizer.supportedLocales().map(\.identifier)
        for id in dialects(for: localeId, supported: supported, region: Locale.current.region?.identifier) {
            guard let candidate = SFSpeechRecognizer(locale: Locale(identifier: id)),
                candidate.supportsOnDeviceRecognition
            else { continue }
            recognizer = candidate
            guard continuous, id == "pt-BR", let name = hints.first else { return listen() }
            return learn(name)
        }
        fail("voice_language_missing")
    }

    /// The microphone opens once the name is taught, or without that when it takes too long.
    private func learn(_ name: String) {
        let started = turn
        let ready = { [weak self] (taught: SFSpeechLanguageModel.Configuration?) in
            guard let self, self.turn == started else { return }
            self.turn += 1
            self.model = taught
            self.listen()
        }
        Task {
            let taught = await nameModel(name)
            DispatchQueue.main.async { ready(taught) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + nameWait) { ready(nil) }
    }

    private func listen() {
        // Teaching the name takes a while: a password field may have come up since the start.
        guard !IsSecureEventInputEnabled() else { return fail("voice_unavailable") }
        let input = audioEngine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { return fail("voice_unavailable") }
        let intake = self.intake
        let meter = self.meter
        let ear = self.ear
        meter.set(!continuous)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            if IsSecureEventInputEnabled() {
                intake.set(nil)
                DispatchQueue.main.async {
                    guard let self, self.open else { return }
                    self.cancel()
                    fail("voice_unavailable")
                }
                return
            }
            let wakes = ear.hears(buffer)
            if wakes { intake.keepAll() }
            intake.append(buffer)
            meter.read(buffer)
            if wakes { DispatchQueue.main.async { self?.wake() } }
        }
        open = true
        failures = 0
        next()
        audioEngine.prepare()
        do {
            try audioEngine.start()
        } catch {
            cancel()
            return fail("voice_unavailable")
        }
        emit(["type": "ready"])
    }

    /// Opens the next request on the microphone that is already open.
    private func next() {
        guard open, let recognizer else { return }
        turn += 1
        let current = turn
        let asked = SFSpeechAudioBufferRecognitionRequest()
        asked.shouldReportPartialResults = true
        asked.requiresOnDeviceRecognition = true
        asked.addsPunctuation = false
        asked.contextualStrings = hints
        asked.customizedLanguageModel = model
        heard = Heard()
        began = nil
        cut = false
        resting = false
        ear.nextRequest()
        ear.wake()
        request = asked
        intake.set(asked)
        task = recognizer.recognitionTask(with: asked) { [weak self] result, error in
            let text = result?.bestTranscription.formattedString
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let closes = result?.speechRecognitionMetadata != nil
            if let result { let m = result.speechRecognitionMetadata; note("T \(current) \(result.isFinal) " + result.bestTranscription.segments.map { String(format: "%@@%.2f+%.2f/%.2f", $0.substring, $0.timestamp, $0.duration, $0.confidence) }.joined(separator: " ") + (m.map { String(format: " META %.2f %.2f", $0.speechStartTimestamp, $0.speechDuration) } ?? "")) } else { note("ERRO \(current) \(error.map { String(describing: $0) } ?? "")".replacingOccurrences(of: "\n", with: " ")) }
            let last = result?.isFinal ?? false
            let failed = error != nil
            DispatchQueue.main.async {
                self?.answer(turn: current, text: text, closes: closes, last: last, failed: failed)
            }
        }
        if continuous { restWhenQuiet(current) }
    }

    /// Nobody talks: no request is open, and the microphone alone waits for the next sound.
    private func restWhenQuiet(_ of: Int) {
        let since = ear.lastSound
        let soonest = DispatchTime.now() + restAfter / 4
        DispatchQueue.main.asyncAfter(deadline: max(since + restAfter, soonest)) { [weak self] in
            guard let self, self.turn == of, self.open, self.heard.text.isEmpty else { return }
            guard self.ear.lastSound == since, self.ear.calm else { return self.restWhenQuiet(of) }
            // A short word alone may still be unwritten after this long: a "no" must not be lost.
            guard !self.ear.settleSound() else { return self.finish(of) }
            self.intake.hold(atMost: beforeSound)
            self.turn += 1
            self.task?.cancel()
            self.task = nil
            guard self.ear.rest(since: since) else { return self.next() }
            self.request = nil
            self.resting = true
        }
    }

    private func wake() {
        if open && resting { next() }
    }

    private func answer(turn answered: Int, text: String?, closes: Bool, last: Bool, failed: Bool) {
        guard answered == turn else { return }
        let before = heard.text
        heard.take(text ?? "", closes: closes)
        if heard.text != before {
            failures = 0
            if !last {
                emit(["type": "partial", "text": heard.text])
                if continuous && open { closeAfterGap(answered) }
            }
        }
        if failed && !last && !continuous && !heard.whole { cut = true }
        // Asked to finish a sound that was no word, it ends with an error: nothing is broken.
        if last || failed { settle(failed: failed && !(continuous && request == nil)) }
    }

    /// Closes sooner, unless more words came since the ones that made a whole command.
    func hurry(_ text: String) {
        guard open, continuous, !text.isEmpty, heard.text == text else { return }
        closeAfterGap(turn, wait: commandGap, hush: commandHush)
    }

    /// The person has the word, or not any more: the screen follows the volume only then.
    func follow(_ on: Bool) {
        if continuous { meter.set(on) }
    }

    /// What was heard was not the person: the next request begins from nothing. A request already
    /// closed may still be writing its last words, so its task ends here too.
    func forget() {
        guard open, continuous else { return }
        gap?.cancel()
        intake.set(nil)
        _ = ear.settleSound()
        task?.cancel()
        next()
    }

    private func closeAfterGap(
        _ of: Int, wait: TimeInterval = utteranceGap, hush: TimeInterval = utteranceGap
    ) {
        guard request != nil else { return }
        began = began ?? .now()
        close(of, by: .now() + wait, hush: ear.tells ? hush : nil)
    }

    /// The words come after the sound they were said with, so the silence counts from the sound. In a
    /// room that is never quiet, or too loud for the ear (no `hush`), it counts from the last new word,
    /// which is `by`.
    private func close(_ of: Int, by: DispatchTime, hush: TimeInterval?) {
        gap?.cancel()
        let limit = (began ?? .now()) + requestAtMost
        let silent = { [ear] in hush.map { min(by, ear.lastSound + $0) } ?? by }
        let quiet = silent()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.turn == of, self.open else { return }
            guard silent() <= max(quiet, .now()) || limit <= .now() else {
                return self.close(of, by: by, hush: hush)
            }
            self.cut = limit < quiet
            _ = self.ear.settleSound()
            self.finish(of)
        }
        gap = work
        DispatchQueue.main.asyncAfter(deadline: min(quiet, limit), execute: work)
    }

    /// No more sound for this request: the recognizer writes what is left of it.
    private func finish(_ of: Int) {
        intake.hold()
        request?.endAudio()
        request = nil
        giveUp(of)
    }

    /// The recognizer may never answer a request that was closed: what was heard is still said once.
    private func giveUp(_ of: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + finishWait) { [weak self] in
            guard let self, self.turn == of else { return }
            // Let go, and the last words never came: what there is may be only the beginning.
            if !self.open && !self.heard.whole { self.cut = true }
            self.settle(failed: false)
        }
    }

    /// One request is over: say what it heard, then listen again or end.
    private func settle(failed: Bool) {
        gap?.cancel()
        if open && continuous { intake.hold() } else { intake.set(nil) }
        let said = heard.text
        task?.cancel()
        task = nil
        request = nil
        turn += 1
        if !said.isEmpty { emit(["type": "final", "text": said, "cut": cut]) }
        guard open else { return emit(["type": "end"]) }
        guard continuous else {
            // Silence ends a request with an error on some versions: that is not a broken microphone.
            close()
            return emit(["type": "end"])
        }
        failures = failed && said.isEmpty ? failures + 1 : 0
        guard failures < 20 else {
            cancel()
            return fail("voice_unavailable")
        }
        let waiting = turn
        DispatchQueue.main.asyncAfter(deadline: .now() + (failures == 0 ? 0 : 0.25)) { [weak self] in
            guard let self, self.turn == waiting else { return }
            self.next()
        }
    }

    private func close() {
        guard open else { return }
        open = false
        audioEngine.inputNode.removeTap(onBus: 0)
        audioEngine.stop()
    }

    /// Ends the take and still says its last words.
    func stop() {
        let listening = task != nil
        close()
        gap?.cancel()
        guard listening else {
            turn += 1
            return emit(["type": "end"])
        }
        request?.endAudio()
        giveUp(turn)
    }

    /// Ends the take and throws away what was said.
    func cancel() {
        close()
        gap?.cancel()
        turn += 1
        intake.set(nil)
        task?.cancel()
        task = nil
        request = nil
        recognizer = nil
        model = nil
        heard = Heard()
    }
}

private func fail(_ code: String) {
    emit(["type": "error", "code": code])
}

private func selfTest() {
    let supported = ["pt-PT", "pt_BR", "es-ES", "es-MX", "es-AR", "en-GB", "en-US", "zh-CN", "zh-TW", "fr-FR", "fr-CA"]
    precondition(dialects(for: "pt-BR", supported: supported, region: "US").first == "pt-BR")
    precondition(dialects(for: "pt-PT", supported: supported, region: "BR").first == "pt-PT")
    precondition(dialects(for: "es", supported: supported, region: "MX").first == "es-MX")
    precondition(dialects(for: "es", supported: supported, region: "US").first == "es-ES")
    precondition(dialects(for: "en", supported: supported, region: "BR").first == "en-US")
    precondition(dialects(for: "fr", supported: supported, region: nil).first == "fr-FR")
    precondition(dialects(for: "zh-TW", supported: supported, region: "CN") == ["zh-TW"])
    precondition(dialects(for: "gn", supported: supported, region: "PY").isEmpty)
    var heard = Heard()
    heard.take("Skyberga", closes: false)
    heard.take("Skyberga abre", closes: true)
    heard.take("", closes: false)
    precondition(heard.text == "Skyberga abre" && heard.whole)
    heard.take("a agenda", closes: false)
    precondition(!heard.whole)
    heard.take("a agenda de amanhã", closes: true)
    precondition(heard.text == "Skyberga abre a agenda de amanhã")
    heard.take("Skyberga abre a agenda de amanhã", closes: true)
    precondition(heard.text == "Skyberga abre a agenda de amanhã")
    var quiet = Quiet()
    func sounds(_ level: Double, _ seconds: Double = 0.02) -> Bool { quiet.sounds(level, for: seconds) }
    precondition(!sounds(-60) && !sounds(-58) && sounds(-40) && sounds(-30) && !sounds(-59))
    precondition(sounds(-45, 20) && !sounds(-44), "a fan is quiet after a while")
    precondition(sounds(-30) && !sounds(-120) && !sounds(-80), "a muted microphone is silence")
    precondition(sounds(-55, 7) && !sounds(-54), "back from mute, the room is quiet again in seconds")
    precondition(quiet.calm && !sounds(-58) && sounds(-30, 20) && !quiet.calm, "a loud room is never calm")
    quiet = Quiet()
    precondition(!sounds(-25) && sounds(-16) && !quiet.standsOut, "a voice close to the noise is not told by its sound")
    precondition(sounds(-9) && quiet.standsOut)
    quiet.forgetVoice(now: -16)
    precondition(!quiet.standsOut, "a loud voice before it does not speak for the next one")
    let ear = Ear()
    func hear(_ level: Float) {
        let sound = AVAudioPCMBuffer(pcmFormat: AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!, frameCapacity: 320)!
        sound.frameLength = 320
        for i in 0..<320 { sound.floatChannelData![0][i] = level }
        _ = ear.hears(sound)
    }
    hear(0.001)
    precondition(!ear.settleSound(), "the quiet of the room asks for no answer")
    hear(0.1)
    hear(0.001)
    precondition(ear.settleSound() && !ear.settleSound(), "a short word is answered for once")
    let phonemes = Set(SFCustomLanguageModelData.supportedPhonemes(locale: Locale(identifier: "pt-BR")))
    precondition(
        phonemes.isEmpty
            || phonemes.isSuperset(of: (brazilianName + brazilianShortName).flatMap { $0.split(separator: " ").map(String.init) }))
    print("Skyberga ASR self-test ok (onDeviceRequired=true, audioOnDisk=false)")
}

private func run(_ json: [String: Any], on host: LocalAsrHost) {
    switch json["op"] as? String {
    case "start":
        host.start(
            localeId: json["locale"] as? String ?? "en",
            continuous: json["continuous"] as? Bool ?? false,
            ask: json["ask"] as? Bool ?? false,
            hints: json["hints"] as? [String] ?? [])
    case "hurry":
        host.hurry(json["text"] as? String ?? "")
    case "level":
        host.follow(json["on"] as? Bool ?? false)
    case "forget":
        host.forget()
    case "stop":
        host.stop()
    case "cancel":
        host.cancel()
    default:
        break
    }
}

switch Array(CommandLine.arguments.dropFirst()) {
case ["--self-test"]:
    selfTest()
    exit(0)
case ["--locales"]:
    let ids = SFSpeechRecognizer.supportedLocales().map(\.identifier).sorted()
    emit(["locales": ids])
    exit(0)
case []:
    let host = LocalAsrHost()
    // Speech answers on the main queue, so the main thread runs it and another one reads.
    let reader = Thread {
        while let line = readLine() {
            guard line.utf8.count <= 4096,
                let data = line.data(using: .utf8),
                let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            else { continue }
            DispatchQueue.main.async { run(json, on: host) }
        }
        DispatchQueue.main.async {
            host.cancel()
            exit(0)
        }
    }
    reader.start()
    RunLoop.main.run()
default:
    exit(1)
}
