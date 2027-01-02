// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// On-device Apple Speech recognition helper for Skyberga local voice on macOS.
// Audio stays strictly in memory (`requiresOnDeviceRecognition = true`); never writes to disk.
//
// One line of JSON per message. In: start, hurry (`text` is already a whole command),
// forget (throw away what was heard, with the microphone left open; with `sound`, 16-bit samples at 16 kHz
// in base64, hear that and then what came after `since`, a time of the clock of this Mac), level (`on`: tell the volume), stop
// (keep what was said) and cancel. Out: ready (the
// microphone is open), partial, final (`cut` when it went past the longest request or its last words
// may be missing; `alone` has how many words came before each short voice followed by a pause, whether
// its word was written or not, and `others` has what else the recognizer took the last words for), level, end (nothing more will come) and error.
import AVFoundation
import Carbon
import Foundation
import SoundAnalysis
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
/// The sound that stays in memory to be heard again from the moment somebody talked over Skyberga.
private let recentAtMost: TimeInterval = 2
/// Without the taught name by then, the microphone opens with the name only as a hint.
private let nameWait: TimeInterval = 5

/// A word said alone, such as a "no", lasts less than this.
private let shortVoice: TimeInterval = 0.9
/// A silence this long between two sounds is a pause, and not the inside of a word.
private let pauseAtLeast: TimeInterval = 0.2
/// The times of a word may be a little off its sound. A longer stretch of sound without a word, up to
/// the length of a word alone, is something nobody wrote.
private let unwrittenAtLeast: TimeInterval = 0.25
/// Words the recognizer itself is this unsure of, with a tenth of a second of sound or more for each
/// letter, are too few for what was said. People say a letter in about 0.07 s.
private let unsureBelow: Float = 0.2
private let letterAtMost: TimeInterval = 0.1
/// From this on, the classifier of macOS makes a short sound a voice. Of 702 short words people said, 698
/// were above it; of 150 coughs, knocks and other noises, 11 were.
private let voiceAtLeast = 0.4
/// It misses some voices in the middle of a phrase, but not the steady pitch of a voice for this long.
private let pitchAtLeast: TimeInterval = 0.07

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
    private var pieces = Pieces()
    /// The last sounds, each with the time it ended.
    private var recent: [(buffer: AVAudioPCMBuffer, end: TimeInterval)] = []

    /// What the microphone hears now.
    func hear(_ buffer: AVAudioPCMBuffer, at time: AVAudioTime) {
        lock.lock()
        let end = (time.isHostTimeValid ? AVAudioTime.seconds(forHostTime: time.hostTime) : 0) + Self.length(buffer)
        recent.append((buffer, end))
        recent.removeAll { $0.end < end - recentAtMost }
        lock.unlock()
        append(buffer)
    }

    /// Throws away what was heard: `sound`, and what came after `since`, wait for the next request.
    func holdAgain(_ sound: Data, since: TimeInterval) {
        lock.lock()
        defer { lock.unlock() }
        (request, holding, keep) = (nil, true, heldAtMost)
        held = recent.filter { $0.end > since }.map(\.buffer)
        if let format = recent.last?.buffer.format, let first = Self.sound(sound, as: format) { held.insert(first, at: 0) }
        heldFor = held.reduce(0) { $0 + Self.length($1) }
    }

    /// The microphone closed: no sound of it stays.
    func clear() {
        set(nil)
        lock.lock()
        recent = []
        pieces.begin()
        lock.unlock()
    }

    func set(_ next: SFSpeechAudioBufferRecognitionRequest?) {
        lock.lock()
        defer { lock.unlock() }
        request = next
        at = 0; note(next == nil ? "FECHA" : "ABRE")
        pieces.begin()
        if next != nil { held.forEach(give) }
        release()
    }

    /// The sounds of the request that is closing.
    func sounds() -> Pieces {
        lock.lock()
        defer { lock.unlock() }
        return pieces
    }

    private func give(_ buffer: AVAudioPCMBuffer) {
        gives(buffer)
        pieces.read(buffer)
        request?.append(buffer)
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

    private func append(_ buffer: AVAudioPCMBuffer) {
        lock.lock()
        defer { lock.unlock() }
        if request != nil { return give(buffer) }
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

    private static func sound(_ data: Data, as format: AVAudioFormat) -> AVAudioPCMBuffer? {
        let samples = data.withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }
        let rate = 16_000.0, count = AVAudioFrameCount(samples.count)
        guard count > 0, let mono = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1),
            let from = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: count),
            let converter = AVAudioConverter(from: mono, to: format),
            let to = AVAudioPCMBuffer(
                pcmFormat: format, frameCapacity: AVAudioFrameCount(Double(count) * format.sampleRate / rate) + 64)
        else { return nil }
        from.frameLength = count
        for (at, sample) in samples.enumerated() { from.floatChannelData![0][at] = Float(Int16(littleEndian: sample)) / 32768 }
        var given = false
        converter.convert(to: to, error: nil) { _, status in
            status.pointee = given ? .endOfStream : .haveData
            defer { given = true }
            return given ? nil : from
        }
        return to.frameLength > 0 ? to : nil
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

/// The sounds of one request by its own clock, and their audio, which stays in memory until the next
/// request.
private struct Pieces {
    struct Piece {
        var start: TimeInterval, end: TimeInterval
        var audio: [Float]
        var short: Bool { end - start <= shortVoice }
    }
    private(set) var all: [Piece] = []
    private(set) var rate = 48000.0
    private var quiet = Quiet()
    private var at: TimeInterval = 0
    /// The silence after the last sound, which is part of it if more comes soon.
    private var after: [Float] = []

    mutating func begin() { (all, at, after) = ([], 0, []) }

    mutating func read(_ buffer: AVAudioPCMBuffer) {
        guard let samples = buffer.floatChannelData?[0] else { return }
        rate = buffer.format.sampleRate
        let block = Int(rate / 50)
        for from in stride(from: 0, to: Int(buffer.frameLength), by: block) {
            let part = Array(UnsafeBufferPointer(start: samples + from, count: min(block, Int(buffer.frameLength) - from)))
            let long = Double(part.count) / rate
            let level = 10 * log10(Double(part.reduce(0) { $0 + $1 * $1 } / Float(part.count)) + 1e-12)
            add(part, sounds: quiet.sounds(level, for: long), for: long)
        }
    }

    private mutating func add(_ part: [Float], sounds: Bool, for long: TimeInterval) {
        defer { at += long }
        guard sounds else {
            if Double(after.count) < pauseAtLeast * rate { after += part }
            return
        }
        if let last = all.last, at - last.end < pauseAtLeast {
            all[all.count - 1].end = at + long
            all[all.count - 1].audio += after
            all[all.count - 1].audio += part
        } else {
            all.append(Piece(start: at, end: at + long, audio: part))
        }
        after = []
    }

    /// The stretches of a sound that no word covers.
    private func unwritten(_ piece: Piece, _ words: [Group]) -> [(TimeInterval, TimeInterval)] {
        var found: [(TimeInterval, TimeInterval)] = []
        var at = piece.start
        func covered(from: TimeInterval, to: TimeInterval) {
            let end = min(from, piece.end), long = end - at
            if long >= unwrittenAtLeast && long <= shortVoice { found.append((at, end)) }
            at = max(at, to)
        }
        for word in words where word.to > at { covered(from: word.from, to: word.to) }
        covered(from: piece.end, to: piece.end)
        return found
    }

    /// How many words came before each short sound that was said alone, or stuck to others and not
    /// written. The only word of a request is the request. Words written together over a pause do not tell
    /// which sound each one was, so the places between them count too, and so does the one before words too
    /// few for their sound.
    func alone(_ words: [Group], isVoice: ([Float]) -> Bool) -> [Int] {
        var found: [Int] = []
        for (index, piece) in all.enumerated() {
            let before = words.filter { $0.from < piece.start - 0.1 }
            if piece.short, index < all.count - 1 || before.count == words.count {
                let count = before.reduce(0) { $0 + $1.count }
                if count <= 3 && isVoice(piece.audio) { found.append(count) }
            }
            for (from, to) in unwritten(piece, words) {
                let count = words.filter { $0.from < from }.reduce(0) { $0 + $1.count }
                let first = Int((from - piece.start) * rate), many = Int((to - from) * rate)
                if count <= 3 && isVoice(Array(piece.audio.dropFirst(first).prefix(many))) { found.append(count) }
            }
        }
        var count = 0
        for group in words {
            if group.few { found.append(count) }
            let paused = all.dropFirst().contains { $0.start > group.from + 0.1 && $0.start < group.to - 0.1 }
            if paused && group.count > 1 { found += (count + 1)..<(count + group.count) }
            count += group.count
        }
        return Array(Set(found.filter { $0 <= 3 })).sorted()
    }
}

/// Tells a voice from a cough or a knock, with the classifier of macOS, on this Mac.
private final class VoiceTeller: NSObject, SNResultsObserving {
    private static let window = 0.975
    private var most = 0.0

    func request(_ request: SNRequest, didProduce result: SNResult) {
        most = max(most, (result as? SNClassificationResult)?.classification(forIdentifier: "speech")?.confidence ?? 0)
    }

    /// How long the sound holds the pitch of a voice: the longest run in which it repeats itself between 75
    /// and 450 times a second, without jumping.
    static func pitch(_ audio: [Float], rate: Double) -> TimeInterval {
        let every = max(1, Int(rate) / 8000), slow = rate / Double(every)
        let sound = stride(from: 0, to: audio.count - every + 1, by: every).map { at in
            audio[at..<(at + every)].reduce(0, +) / Float(every)
        }
        let window = Int(0.032 * slow), step = Int(0.01 * slow), shortest = Int(slow / 450), longest = Int(slow / 75)
        let softest = (sound.map(abs).max() ?? 0) * 0.05
        func centered(_ from: Int) -> [Float] {
            let part = sound[from..<(from + window)], mean = part.reduce(0, +) / Float(window)
            return part.map { $0 - mean }
        }
        var best = 0, run = 0, before = 0.0
        for from in stride(from: 0, to: sound.count - window - longest, by: step) {
            let here = centered(from), energy = here.reduce(0) { $0 + $1 * $1 }
            guard (energy / Float(window)).squareRoot() > softest else { run = 0; continue }
            let alike = (shortest..<longest).map { lag in
                let there = centered(from + lag)
                let both = zip(here, there).reduce(Float(0)) { $0 + $1.0 * $1.1 }
                return both / (energy * there.reduce(0) { $0 + $1 * $1 } + 1e-12).squareRoot()
            }
            let most = alike.max() ?? 0
            guard most >= 0.88, let lag = alike.firstIndex(where: { $0 >= 0.9 * most }) else { run = 0; continue }
            let tone = log2(slow / Double(shortest + lag))
            run = run > 0 && abs(tone - before) < 0.17 ? run + 1 : 1
            before = tone
            best = max(best, run)
        }
        return Double(best) * 0.01
    }

    /// With any doubt it is a voice.
    static func isVoice(_ audio: [Float], rate: Double) -> Bool {
        let tom = pitch(audio, rate: rate); note(String(format: "TOM %.2f %.2f", tom, Double(audio.count) / rate)); if tom >= pitchAtLeast { return true }
        let side = Int(rate * window / 2), count = audio.count + 2 * side
        guard let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1),
            let sound = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)),
            let asked = try? SNClassifySoundRequest(classifierIdentifier: .version1)
        else { return true }
        sound.frameLength = AVAudioFrameCount(count)
        for i in 0..<count {
            let inside = audio.indices.contains(i - side) ? audio[i - side] : 0
            sound.floatChannelData![0][i] = inside + .random(in: -0.0003...0.0003)
        }
        asked.windowDuration = CMTime(seconds: window, preferredTimescale: 48000)
        let teller = VoiceTeller(), stream = SNAudioStreamAnalyzer(format: format)
        guard (try? stream.add(asked, withObserver: teller)) != nil else { return true }
        stream.analyze(sound, atAudioFramePosition: 0)
        stream.completeAnalysis()
        note(String(format: "VOZ %.3f %.2f", teller.most, Double(audio.count) / rate))
        return teller.most >= voiceAtLeast
    }
}

/// When the microphone last heard a sound. The audio thread writes it; the main queue reads it.
private final class Ear: @unchecked Sendable {
    private let lock = NSLock()
    private var quiet = Quiet()
    private var last = DispatchTime.now()
    private var onset = DispatchTime.now()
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
        if last + pauseAtLeast < .now() { onset = .now() }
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

    /// When the last sound that came after a pause began.
    var lastOnset: DispatchTime {
        lock.lock()
        defer { lock.unlock() }
        return onset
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

/// Words the recognizer wrote together: when they were said, how many they are, and whether they are too
/// few for their sound.
private typealias Group = (from: TimeInterval, to: TimeInterval, count: Int, few: Bool)

private func group(_ part: SFTranscriptionSegment) -> Group {
    let count = part.substring.split(separator: " ").count
    let few = count > 1 && part.confidence < unsureBelow && part.duration >= letterAtMost * Double(part.substring.count)
    return (part.timestamp, part.timestamp + part.duration, count, few)
}

/// What one request heard. After a pause the recognizer starts its text again from nothing, right
/// after an answer that carries metadata: what came before the pause is kept here.
private struct Heard {
    private var closed = ""
    private(set) var text = ""
    private var closedGroups: [Group] = []
    /// Only the answers that close a stretch tell the times.
    private(set) var groups: [Group] = []
    /// Whether the recognizer finished with everything it heard so far.
    var whole: Bool { text == closed }

    mutating func take(_ next: String, closes: Bool, groups timed: [Group] = []) {
        guard !next.isEmpty else { return }
        let goesOn = closed.isEmpty || next.hasPrefix(closed)
        text = goesOn ? next : closed + " " + next
        guard closes else { return }
        closed = text
        closedGroups = goesOn ? timed : closedGroups + timed
        groups = closedGroups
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
    private var others: [String] = []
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
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, time in
            if IsSecureEventInputEnabled() {
                intake.clear()
                DispatchQueue.main.async {
                    guard let self, self.open else { return }
                    self.cancel()
                    fail("voice_unavailable")
                }
                return
            }
            let wakes = ear.hears(buffer)
            if wakes { intake.keepAll() }
            intake.hear(buffer, at: time)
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
        others = []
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
            if let result { let m = result.speechRecognitionMetadata; note("T \(current) \(result.isFinal) " + result.bestTranscription.segments.map { String(format: "%@@%.2f+%.2f/%.2f", $0.substring, $0.timestamp, $0.duration, $0.confidence) }.joined(separator: " ") + (m.map { String(format: " META %.2f %.2f", $0.speechStartTimestamp, $0.speechDuration) } ?? "")); if result.isFinal { note("OUTRAS " + result.transcriptions.dropFirst().map(\.formattedString).joined(separator: " | ")) } } else { note("ERRO \(current) \(error.map { String(describing: $0) } ?? "")".replacingOccurrences(of: "\n", with: " ")) }
            let last = result?.isFinal ?? false
            let failed = error != nil
            let groups = result?.bestTranscription.segments.map(group)
            let others = result?.transcriptions.dropFirst().map(\.formattedString)
            DispatchQueue.main.async {
                guard let self, self.turn == current else { return }
                // A "no" left out is near the beginning, and the line has a longest size.
                if closes || last { self.others += (others ?? []).prefix(10).map { String($0.prefix(80)) } }
                self.answer(text: text, groups: groups ?? [], closes: closes, last: last, failed: failed)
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

    private func answer(text: String?, groups: [Group], closes: Bool, last: Bool, failed: Bool) {
        let before = heard.text
        heard.take(text ?? "", closes: closes, groups: groups)
        if heard.text != before {
            failures = 0
            if !last {
                emit(["type": "partial", "text": heard.text])
                if continuous && open { closeAfterGap(turn) }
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
    /// closed may still be writing its last words, so its task ends here too. Somebody who talked over
    /// Skyberga is heard again.
    func forget(again: (sound: Data, since: TimeInterval)?) {
        guard open, continuous else { return }
        gap?.cancel()
        if let again { intake.holdAgain(again.sound, since: again.since) } else { intake.set(nil) }
        _ = ear.settleSound()
        task?.cancel()
        next()
    }

    private func closeAfterGap(
        _ of: Int, wait: TimeInterval = utteranceGap, hush: TimeInterval = utteranceGap
    ) {
        guard request != nil else { return }
        began = began ?? .now()
        close(of, word: .now(), by: .now() + wait, hush: ear.tells ? hush : nil)
    }

    /// The words come after the sound they were said with, so the silence counts from the sound. In a
    /// room that is never quiet, or too loud for the ear (no `hush`), it counts from the last new word,
    /// which is `by`. Somebody who began to talk again after the last `word` is never cut in the middle:
    /// what they say may still be unwritten.
    private func close(_ of: Int, word: DispatchTime, by: DispatchTime, hush: TimeInterval?) {
        gap?.cancel()
        let limit = (began ?? .now()) + requestAtMost
        let silent = { [ear] in
            guard let hush else { return by }
            return ear.lastOnset > word ? ear.lastSound + hush : min(by, ear.lastSound + hush)
        }
        let quiet = silent()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.turn == of, self.open else { return }
            guard silent() <= max(quiet, .now()) || limit <= .now() else {
                return self.close(of, word: word, by: by, hush: hush)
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
        let sounds = intake.sounds()
        if open && continuous { intake.hold() } else { intake.set(nil) }
        let said = heard.text
        note("SONS " + sounds.all.map { String(format: "%.2f-%.2f%@", $0.start, $0.end, $0.short ? "*" : "") }.joined(separator: " "))
        let alone = sounds.alone(heard.groups) { VoiceTeller.isVoice($0, rate: sounds.rate) }
        task?.cancel()
        task = nil
        request = nil
        turn += 1
        if !said.isEmpty || !alone.isEmpty { emit(["type": "final", "text": said, "cut": cut, "alone": alone, "others": others]) }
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
        intake.clear()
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
    heard.take("Skyberga abre a agenda de amanhã", closes: true, groups: [(0, 1, 1)])
    heard.take("às dez", closes: true, groups: [(2, 3, 2)])
    precondition(heard.groups.map(\.count) == [1, 2], "the times of every stretch are kept")
    heard = Heard()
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
    var pieces = Pieces()
    func says(_ level: Float, _ seconds: Double) {
        let sound = AVAudioPCMBuffer(pcmFormat: AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!, frameCapacity: 320)!
        sound.frameLength = 320
        for i in 0..<320 { sound.floatChannelData![0][i] = level }
        for _ in 0..<Int((seconds * 50).rounded()) { pieces.read(sound) }
    }
    for (level, seconds) in [(0.001, 0.5), (0.1, 1), (0.001, 1), (0.1, 0.3), (0.001, 0.8), (0.1, 1.2), (0.001, 1)] as [(Float, Double)] {
        says(level, seconds)
    }
    precondition(pieces.all.map(\.short) == [false, true, false])
    func alone(_ words: [(TimeInterval, TimeInterval, Int)], few: Bool = false, isVoice: ([Float]) -> Bool) -> [Int] {
        pieces.alone(words.map { ($0.0, $0.1, $0.2, few) }, isVoice: isVoice)
    }
    precondition(alone([(0.5, 1.5, 1), (3.6, 4.8, 3)]) { _ in true } == [1], "a short voice nobody wrote, after the name")
    precondition(alone([(0.5, 1.5, 1), (2.5, 4.8, 1), (4.8, 5, 3)]) { _ in true } == [1], "or whose word is there")
    precondition(alone([(0.5, 1.5, 1), (3.6, 4.8, 3)]) { _ in false }.isEmpty, "a knock is no voice")
    precondition(alone([(0.5, 4.8, 4)]) { _ in false } == [1, 2, 3], "words written over a pause are in doubt")
    func stuck(_ audio: [Float]) -> Bool { audio.count >= 6000 && audio.count < 7000 }
    precondition(alone([(0.5, 1.5, 1), (4, 4.8, 3)], isVoice: stuck) == [1], "a voice stuck to the request that nobody wrote")
    precondition(alone([(0.5, 1.1, 1), (3.6, 4.8, 3)], isVoice: stuck) == [1], "or to the name")
    precondition(alone([(0.5, 1.5, 1), (3.7, 4.7, 3)], isVoice: { $0.count != 4800 }).isEmpty, "the times of a word are not exact")
    precondition(alone([(3.6, 4.8, 1)], few: true) { _ in false } == [0], "words too few for their sound are in doubt")
    pieces.begin()
    says(0.1, 0.3)
    says(0.001, 1)
    precondition(alone([(0, 0.3, 1)]) { _ in true }.isEmpty, "the only word of a request is the request")
    precondition(alone([]) { _ in true } == [0], "a request that wrote nothing tells that there was a voice")
    precondition(!VoiceTeller.isVoice([Float](repeating: 0, count: 8000), rate: 16000), "silence is no voice")
    var hum = [Float](repeating: 0, count: 8000)
    for at in 0..<8000 {
        for tone in 1...8 { hum[at] += 0.1 / Float(tone) * sin(Float(at * tone) * 2 * Float.pi * 140 / 16000) }
    }
    precondition(VoiceTeller.pitch(hum, rate: 16000) > 0.3, "a voice holds its pitch")
    let hiss = (0..<8000).map { _ in Float.random(in: -0.1...0.1) }
    precondition(VoiceTeller.pitch(hiss, rate: 16000) < pitchAtLeast, "a hiss does not")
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
        let sound = (json["sound"] as? String).flatMap { Data(base64Encoded: $0) }
        host.forget(again: sound.flatMap { sound in (json["since"] as? Double).map { (sound, $0) } })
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
            guard line.utf8.count <= 100_000,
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
