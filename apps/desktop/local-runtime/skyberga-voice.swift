// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga's spoken reply, with a voice installed on this Mac. Nothing leaves it or is recorded.
//
// One line of JSON per message. In: warm (`locale`: get ready, in silence), say (`speechId`, `locale`
// and `parts`, said one after the other; `listen`: go quiet when somebody talks over it), more
// (`speechId`, `from` and the `parts` that go on) and stop. Out, for each part: start (the voice began
// it), end, or cancelled (it was stopped, or never began); over, when somebody talked over it; and
// error, when this Mac has no voice for the language.
import AVFoundation
import Accelerate
import Carbon
import Foundation

private func emit(_ object: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: object) else { return }
    data.append(10)
    try? FileHandle.standardOutput.write(contentsOf: data)
}

/// The voice for the language: the same region before another one, and the best recorded first.
private func pick(_ locale: String, from voices: [(id: String, language: String, quality: Int)]) -> String? {
    let wanted = locale.replacingOccurrences(of: "_", with: "-").lowercased()
    let base = wanted.split(separator: "-").first.map(String.init) ?? wanted
    let same = voices.filter { $0.language.lowercased().split(separator: "-").first.map(String.init) == base }
    let exact = same.filter { $0.language.lowercased() == wanted }
    let pool = exact.isEmpty ? same : exact
    return pool.max { $0.quality < $1.quality }?.id
}

private let rate = 16_000.0
private let block = 256

/// Takes the voice this Mac plays out of what the microphone hears, and tells when something else is
/// left. It learns how the room gives the voice back, and keeps that from one reply to the next.
private final class Echo {
    private static let parts = 16
    /// Blocks of its own voice needed to know a room, and to find it again in each reply.
    private static let learns = 125
    private static let confirms = 30
    /// Blocks in a row, 0.14 s, that tell somebody from a hole in the sound of a busy Mac.
    private static let lasts = 9
    /// However well it knows the room, less than this of its own voice is nobody.
    private static let least: Float = 0.01
    /// How far from where it was the sound may come back in the next reply, in samples.
    private static let reach = 600
    private static let kept = 32 * block + 2 * reach
    private static let size = block * 2
    private static let bins = block + 1
    private static let edges = [5, 7, 8, 11, 14, 19, 24, 32, 41, 54, 70, 92, 120]
    private let forward = vDSP_DFT_zop_CreateSetup(nil, vDSP_Length(size), .FORWARD)!
    private let inverse = vDSP_DFT_zop_CreateSetup(nil, vDSP_Length(size), .INVERSE)!
    private typealias Wave = (re: [Float], im: [Float])
    private static let none: Wave = ([Float](repeating: 0, count: bins), [Float](repeating: 0, count: bins))
    private let window = (0..<size).map { Float(0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(size - 1))) }
    private var filter = [Wave](repeating: none, count: parts)
    private var past = [Wave](repeating: none, count: parts)
    private var power = [Float](repeating: 1e-3, count: bins)
    private var left = [Float](repeating: 1, count: 12)
    private var rest: [Float]?, echo: [Float]?, floor: [Float]?
    private var lastOut = [Float](repeating: 0, count: block), lastRest = [Float](repeating: 0, count: block)
    private var run = 0
    /// The last block heard, without the voice.
    private(set) var clean = [Float](repeating: 0, count: block)
    private var age = 0
    private var heardLately = [Float](repeating: 0, count: kept), echoLately = [Float](repeating: 0, count: kept)
    /// Blocks left to find the room again, and then to fill the past of the filter.
    private var finding = 0, filling = 0
    /// The room is known in this reply. Somebody talking does not make it unknown.
    private var sure = false
    /// How much later than before the sound comes back. The caller reads what was played by it.
    private(set) var later = 0
    private var heardPower: Float = 0, restPower: Float = 0, quietest: Float = 1

    deinit {
        vDSP_DFT_DestroySetup(forward)
        vDSP_DFT_DestroySetup(inverse)
    }

    private func spectrum(_ x: [Float]) -> Wave {
        let zero = [Float](repeating: 0, count: Self.size)
        var re = zero, im = zero
        vDSP_DFT_Execute(forward, x, zero, &re, &im)
        return (Array(re[0..<Self.bins]), Array(im[0..<Self.bins]))
    }

    private func wave(_ x: Wave) -> [Float] {
        var re = x.re, im = x.im
        for k in stride(from: block - 1, to: 0, by: -1) { re.append(x.re[k]); im.append(-x.im[k]) }
        var out = [Float](repeating: 0, count: Self.size), other = out
        vDSP_DFT_Execute(inverse, re, im, &out, &other)
        return out.map { $0 / Float(Self.size) }
    }

    private func bands(_ x: Wave) -> [Float] {
        (0..<12).map { b in (Self.edges[b]..<Self.edges[b + 1]).reduce(0) { $0 + x.re[$1] * x.re[$1] + x.im[$1] * x.im[$1] } }
    }

    /// Ready for the next reply, with no sound of this one kept. The room is the same, but the sound
    /// before it is not, nor when it comes back.
    func begin() {
        past = [Wave](repeating: Self.none, count: Self.parts)
        lastOut = [Float](repeating: 0, count: block)
        lastRest = lastOut
        (rest, echo, floor, run) = (nil, nil, nil, 0)
        (heardPower, restPower) = (0, 0)
        quietest = 1
        finding = age > Self.learns ? Self.confirms : 0
        (filling, sure) = (0, false)
        heardLately = [Float](repeating: 0, count: Self.kept)
        echoLately = heardLately
    }

    /// Where the voice came back in this reply, and how much it looks like what was expected.
    private func found() -> (by: Int, like: Float, here: Float) {
        let reach = Self.reach, count = Self.kept - 2 * reach
        let heard = Array(heardLately[reach..<(reach + count)])
        let size = heard.reduce(0) { $0 + $1 * $1 }.squareRoot() + 1e-9
        var best = (by: 0, like: -Float.infinity, here: Float(0))
        echoLately.withUnsafeBufferPointer { echo in
            for at in 0...(2 * reach) {
                var both: Float = 0, own: Float = 0
                vDSP_dotpr(heard, 1, echo.baseAddress! + at, 1, &both, vDSP_Length(count))
                vDSP_svesq(echo.baseAddress! + at, 1, &own, vDSP_Length(count))
                let like = both / (size * (own + 1e-9).squareRoot())
                if like > best.like { (best.by, best.like) = (at - reach, like) }
                if at == reach { best.here = like }
            }
        }
        return best
    }

    private func find() {
        let place = found()
        guard place.like >= 0.6 else {
            // Another room: everything is learned again.
            age = 0
            left = [Float](repeating: 1, count: 12)
            return
        }
        if abs(place.by) >= 2, place.like > place.here + 0.01 { later -= place.by }
        past = [Wave](repeating: Self.none, count: Self.parts)
        lastOut = [Float](repeating: 0, count: block)
        filling = Self.parts
        sure = true
    }

    /// True when somebody else is heard. `out` is what was played and `heard` what came back.
    func over(out: [Float], heard: [Float]) -> Bool {
        past.removeLast()
        past.insert(spectrum(lastOut + out), at: 0)
        lastOut = out
        // No room is this silent: the Mac lost a piece of the sound, or the microphone is off.
        guard heard.filter({ $0 == 0 }).count <= 32 else {
            lastRest = [Float](repeating: 0, count: block)
            clean = lastRest
            run = 0
            return false
        }
        var guess = Self.none
        for p in 0..<Self.parts {
            for k in 0..<Self.bins {
                guess.re[k] += filter[p].re[k] * past[p].re[k] - filter[p].im[k] * past[p].im[k]
                guess.im[k] += filter[p].re[k] * past[p].im[k] + filter[p].im[k] * past[p].re[k]
            }
        }
        let back = wave(guess)
        let remains = (0..<block).map { heard[$0] - back[block + $0] }
        clean = remains
        let plays = out.reduce(0) { $0 + $1 * $1 } / Float(block) > 1e-5
        heardLately = Array(heardLately.dropFirst(block) + heard)
        echoLately = Array(echoLately.dropFirst(block) + back[block...])
        if finding > 0 || filling > 0 {
            lastRest = remains
            if filling > 0 { filling -= 1 } else if plays {
                finding -= 1
                if finding == 0 { find() }
            }
            return false
        }
        let error = spectrum([Float](repeating: 0, count: block) + remains)
        let now = bands(spectrum(zip(lastRest + remains, window).map { $0 * $1 })), voice = bands(guess)
        lastRest = remains
        rest = rest.map { old in (0..<12).map { 0.5 * old[$0] + 0.5 * now[$0] } } ?? now
        echo = echo.map { old in (0..<12).map { max(voice[$0], 0.75 * old[$0]) } } ?? voice
        floor = floor.map { old in (0..<12).map { rest![$0] < old[$0] ? rest![$0] : old[$0] * 1.01 } } ?? rest
        let votes = (0..<12).filter { rest![$0] > 5 * left[$0] * echo![$0] + 6 * floor![$0] }.count
        run = votes >= 4 ? min(Self.lasts + 4, run + 1) : max(0, run - 1)
        let heardNow = heard.reduce(0) { $0 + $1 * $1 } / Float(block)
        quietest = min(heardNow + 1e-9, quietest * 1.001)
        // Before the room is known, a stranger and its own voice look the same: it goes on learning.
        if plays && run == 0 {
            heardPower += 0.05 * (heardNow - heardPower)
            restPower += 0.05 * (remains.reduce(0) { $0 + $1 * $1 } / Float(block) - restPower)
        }
        // The voice follows the filter, or does not come back at all, as with headphones.
        if age > Self.learns && (restPower * 10 < heardPower || heardPower < quietest * 4) { sure = true }
        let learn = !sure || run == 0
        if !sure || (run == 0 && votes < 2) {
            for b in 0..<12 where echo![b] > 20 * floor![b] {
                let share = rest![b] / (echo![b] + 1e-9)
                left[b] = min(4, max(Self.least, left[b] + (share > left[b] || !sure ? 0.3 : 0.01) * (share - left[b])))
            }
        }
        if plays { age += 1 }
        for k in 0..<Self.bins {
            let sum = past.reduce(Float(0)) { $0 + $1.re[k] * $1.re[k] + $1.im[k] * $1.im[k] }
            power[k] = 0.9 * power[k] + 0.1 * sum
        }
        let pace: Float = learn ? 0.5 : 0.01
        for p in 0..<Self.parts {
            var step = Self.none
            for k in 0..<Self.bins {
                let gain = pace / (power[k] + 1e-2)
                step.re[k] = gain * (past[p].re[k] * error.re[k] + past[p].im[k] * error.im[k])
                step.im[k] = gain * (past[p].re[k] * error.im[k] - past[p].im[k] * error.re[k])
            }
            let learned = spectrum(Array(wave(step)[0..<block]) + [Float](repeating: 0, count: block))
            for k in 0..<Self.bins { filter[p].re[k] += learned.re[k]; filter[p].im[k] += learned.im[k] }
        }
        return run >= Self.lasts && sure
    }
}

/// Sound kept by the clock of the Mac, so what was played and what was heard can be put side by side.
private struct Tape {
    private(set) var start = 0
    private(set) var samples: [Float] = []
    private var converter: AVAudioConverter?
    /// When the next piece begins, if no sound was lost in between.
    private var due: Double?
    private static let mono = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1)!
    var end: Int { start + samples.count }

    mutating func add(_ buffer: AVAudioPCMBuffer, at time: AVAudioTime) {
        guard time.isHostTimeValid, buffer.frameLength > 0 else { return }
        if converter?.inputFormat != buffer.format {
            converter = AVAudioConverter(from: buffer.format, to: Self.mono)
            due = nil
        }
        let from = AVAudioTime.seconds(forHostTime: time.hostTime), pace = buffer.format.sampleRate
        let lost = due.map { from - $0 } ?? 0
        due = from + Double(buffer.frameLength) / pace
        if samples.isEmpty || abs(lost) > 0.5 {
            samples = []
            start = Int(from * rate)
        } else if lost > 0.001 {
            // Sound that never came keeps its place, or everything after it would seem to come early.
            samples += [Float](repeating: 0, count: Int((lost * rate).rounded()))
        } else if lost < -0.001 {
            samples.removeLast(min(samples.count, Int((-lost * rate).rounded())))
        }
        let room = AVAudioFrameCount(Double(buffer.frameLength) * rate / pace) + 64
        guard let converter, let out = AVAudioPCMBuffer(pcmFormat: Self.mono, frameCapacity: room) else { return }
        var given = false
        converter.convert(to: out, error: nil) { _, status in
            status.pointee = given ? .noDataNow : .haveData
            defer { given = true }
            return given ? nil : buffer
        }
        samples += UnsafeBufferPointer(start: out.floatChannelData![0], count: Int(out.frameLength))
        let spare = samples.count - Int(rate)
        if spare > 0 { samples.removeFirst(spare); start += spare }
    }

    func cut(_ from: Int) -> [Float]? {
        from >= start && from + block <= end ? Array(samples[(from - start)..<(from - start + block)]) : nil
    }

    mutating func clear() { (samples, due) = ([], nil) }
}

/// Hears whether somebody talks over the voice. The sound stays in memory, for two seconds at most.
private final class Listener: @unchecked Sendable {
    private let queue = DispatchQueue(label: "mexerica.skyberga.voice.listener")
    private let echo = Echo()
    private var engine: AVAudioEngine?
    private var out = Tape(), heard = Tape()
    private var at = 0
    private var on = false
    private var speechId = ""
    /// The last sounds without the voice: whoever talks over it is only told after a word or two.
    private var clean: [Float] = []
    private let found: (String, TimeInterval, Data) -> Void

    init(found: @escaping (String, TimeInterval, Data) -> Void) { self.found = found }

    func start(_ speechId: String) {
        guard engine == nil, AVCaptureDevice.authorizationStatus(for: .audio) == .authorized,
            !IsSecureEventInputEnabled()
        else { return }
        let engine = AVAudioEngine(), input = engine.inputNode, format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { return }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, time in
            guard !IsSecureEventInputEnabled() else {
                DispatchQueue.main.async { self?.stop() }
                return
            }
            self?.queue.async { self?.hear(buffer, time) }
        }
        do { try engine.start() } catch { return input.removeTap(onBus: 0) }
        self.engine = engine
        queue.sync {
            self.speechId = speechId
            at = 0
            clean = []
            on = true
        }
    }

    func stop() {
        engine?.inputNode.removeTap(onBus: 0)
        engine?.stop()
        engine = nil
        queue.sync {
            on = false
            clean = []
            echo.begin()
            out.clear()
            heard.clear()
        }
    }

    func played(_ buffer: AVAudioPCMBuffer, _ time: AVAudioTime) {
        queue.async { [self] in
            guard on else { return }
            out.add(buffer, at: time)
            compare()
        }
    }

    private func hear(_ buffer: AVAudioPCMBuffer, _ time: AVAudioTime) {
        guard on else { return }
        heard.add(buffer, at: time)
        compare()
    }

    private func compare() {
        guard !out.samples.isEmpty, !heard.samples.isEmpty else { return }
        // A little ahead: what is heard never comes before what was played.
        let ahead = 160
        while on {
            let shift = ahead - echo.later
            at = max(at, heard.start, out.start - shift)
            guard let back = heard.cut(at), let voice = out.cut(at + shift) else { return }
            at += block
            let over = echo.over(out: voice, heard: back)
            clean = (clean + echo.clean).suffix(Int(2 * rate))
            guard over else { continue }
            on = false
            let sound = clean.map { Int16(max(-1, min(1, $0)) * 32767).littleEndian }.withUnsafeBytes { Data($0) }
            DispatchQueue.main.async { [self, id = speechId, since = Double(at) / rate] in found(id, since, sound) }
        }
    }
}

/// Everything here runs on the main queue.
private final class Voice: NSObject {
    private struct Item {
        let text: String, speechId: String, part: Int
    }
    private let synthesizer = AVSpeechSynthesizer()
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private var format: AVAudioFormat?
    private var voice: AVSpeechSynthesisVoice?
    private var locale = ""
    /// Written and not yet over, the one being said first.
    private var waiting: [Item] = []
    /// How many of them were already turned into sound.
    private var made = 0
    private var making = false
    /// Tells the sound of a speech that was stopped from the one that came after it.
    private var turn = 0
    private var listens = false
    /// The last part told as begun, so one that is said again is not told twice.
    private var begunPart = -1
    private lazy var listener = Listener { [weak self] id, since, sound in
        // Told late, it may be about a speech already over, or after the microphone was closed.
        guard let self, self.listens, self.waiting.first?.speechId == id else { return }
        self.stop()
        emit(["type": "over", "speechId": id, "since": since, "sound": sound.base64EncodedString()])
    }

    override init() {
        super.init()
        engine.attach(player)
        NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main
        ) { [weak self] _ in self?.moved() }
    }

    /// Chooses the voice and opens the sound of the Mac, which takes about a second the first time.
    func warm(_ next: String) {
        if voice != nil && next == locale { return }
        locale = next
        let installed = AVSpeechSynthesisVoice.speechVoices()
            .map { (id: $0.identifier, language: $0.language, quality: $0.quality.rawValue) }
        // The system's own choice for the language, unless a better recorded one was installed.
        let usual = AVSpeechSynthesisVoice(language: locale)
        let best = pick(locale, from: installed).flatMap(AVSpeechSynthesisVoice.init(identifier:))
        voice = (best?.quality.rawValue ?? 0) > (usual?.quality.rawValue ?? 0) ? best : usual ?? best
        guard let voice, waiting.isEmpty else { return }
        let first = AVSpeechUtterance(string: "a")
        first.voice = voice
        making = true
        let mine = turn
        write(first) { [weak self] buffer in
            guard let self, self.turn == mine else { return }
            if let buffer { return _ = self.open(buffer.format) }
            self.making = false
            self.make()
            self.rest()
        }
    }

    /// The sound of one utterance, in pieces, and then nothing once.
    private func write(_ utterance: AVSpeechUtterance, _ piece: @escaping (AVAudioPCMBuffer?) -> Void) {
        var over = false
        synthesizer.write(utterance) { buffer in
            let sound = (buffer as? AVAudioPCMBuffer).flatMap { $0.frameLength > 0 ? $0 : nil }
            DispatchQueue.main.async {
                if over { return }
                over = sound == nil
                piece(sound)
            }
        }
    }

    private func open(_ next: AVAudioFormat) -> Bool {
        let float = AVAudioFormat(standardFormatWithSampleRate: next.sampleRate, channels: 1)!
        if format != float {
            format = float
            engine.connect(player, to: engine.mainMixerNode, format: float)
            player.removeTap(onBus: 0)
            player.installTap(onBus: 0, bufferSize: 1024, format: float) { [weak self] buffer, time in
                self?.listener.played(buffer, time)
            }
        }
        if !engine.isRunning {
            engine.prepare()
            do { try engine.start() } catch { return false }
        }
        if !player.isPlaying { player.play() }
        return true
    }

    func say(_ parts: [String], speechId: String, locale: String, listen: Bool) {
        stop()
        warm(locale)
        guard voice != nil else { return emit(["type": "error", "speechId": speechId]) }
        listens = listen
        begunPart = -1
        more(parts, speechId: speechId, from: 0)
    }

    /// Goes on with what is being said, with no gap: the next parts are made while this one is heard.
    func more(_ parts: [String], speechId: String, from: Int) {
        for (part, text) in parts.enumerated() { waiting.append(Item(text: text, speechId: speechId, part: from + part)) }
        make()
    }

    private func make() {
        guard !making, made < waiting.count, let voice else { return }
        let item = waiting[made], mine = turn
        let utterance = AVSpeechUtterance(string: item.text)
        utterance.voice = voice
        made += 1
        making = true
        var begun = false
        write(utterance) { [weak self] buffer in
            guard let self, self.turn == mine else { return }
            if let buffer, let sound = self.floats(buffer), self.open(buffer.format) {
                if !begun {
                    begun = true
                    if self.listens { self.listener.start(item.speechId) }
                    self.mark(item, "start", mine)
                }
                return self.player.scheduleBuffer(sound)
            }
            guard buffer == nil else { return }
            self.mark(item, "end", mine)
            self.making = false
            self.make()
        }
    }

    private func floats(_ buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        let float = AVAudioFormat(standardFormatWithSampleRate: buffer.format.sampleRate, channels: 1)!
        guard buffer.format != float else { return buffer }
        guard let out = AVAudioPCMBuffer(pcmFormat: float, frameCapacity: buffer.frameLength),
            let converter = AVAudioConverter(from: buffer.format, to: float),
            (try? converter.convert(to: out, from: buffer)) != nil
        else { return nil }
        return out
    }

    /// A breath of silence in line with the sound: when it is heard, so is what comes next to it.
    private func mark(_ item: Item, _ type: String, _ of: Int) {
        guard let format, engine.isRunning,
            let silence = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(format.sampleRate / 100))
        else { return passed(item, type, of) }
        silence.frameLength = silence.frameCapacity
        memset(silence.floatChannelData![0], 0, Int(silence.frameLength) * 4)
        player.scheduleBuffer(silence, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            DispatchQueue.main.async { self?.passed(item, type, of) }
        }
    }

    private func passed(_ item: Item, _ type: String, _ of: Int) {
        guard turn == of else { return }
        if type == "end" {
            waiting.removeFirst()
            made -= 1
            if waiting.isEmpty { listener.stop() }
            rest()
        } else {
            guard item.part > begunPart else { return }
            begunPart = item.part
        }
        tell(type, item.speechId, item.part)
    }

    /// Headphones came or went: the sentence being said is said again on the new output.
    private func moved() {
        format = nil
        guard !waiting.isEmpty else { return }
        hush()
        make()
    }

    /// With nothing to say the output is let go: an open one costs, and keeps the Mac awake. What took
    /// long the first time stays ready.
    private func rest() {
        guard waiting.isEmpty else { return }
        player.stop()
        engine.pause()
    }

    private func hush() {
        turn += 1
        made = 0
        making = false
        player.stop()
        synthesizer.stopSpeaking(at: .immediate)
        listener.stop()
    }

    /// The person closed the microphone: what is left of this speech is said without listening.
    func deaf() {
        listens = false
        listener.stop()
    }

    /// Parts that never began are told as cancelled too: nobody waits for a start that never comes.
    func stop() {
        let left = waiting
        waiting = []
        guard !left.isEmpty else { return }
        hush()
        rest()
        for item in left { tell("cancelled", item.speechId, item.part) }
    }

    private func tell(_ type: String, _ speechId: String, _ part: Int) {
        emit(["type": type, "speechId": speechId, "part": part])
    }
}

private func selfTest() {
    let voices = [
        (id: "pt", language: "pt-PT", quality: 3), (id: "br", language: "pt-BR", quality: 1),
        (id: "br2", language: "pt-BR", quality: 2), (id: "en", language: "en-US", quality: 1),
    ]
    precondition(pick("pt-BR", from: voices) == "br2")
    precondition(pick("pt", from: voices) == "pt")
    precondition(pick("en_GB", from: voices) == "en")
    precondition(pick("gn", from: voices) == nil)
    // A voice-like noise comes back late, softer and blurred. Alone it is nobody; with another one, it is.
    var seed: UInt32 = 7
    func noise() -> Float {
        seed = seed &* 1_664_525 &+ 1_013_904_223
        return Float(seed >> 8) / Float(1 << 24) - 0.5
    }
    let echo = Echo()
    var line = [Float](repeating: 0, count: 2000), alone = 0, after: Int?
    for k in 0..<900 {
        let loud: Float = k % 40 < 30 ? 0.3 : 0
        let out = (0..<block).map { _ in noise() * loud }
        line = Array((line + out).suffix(2000))
        let back = (0..<block).map { i in
            let at = 2000 - block + i
            return 0.5 * line[at - 300] + 0.2 * line[at - 700] + noise() * 0.002 + (k >= 800 ? noise() * 0.25 : 0)
        }
        if echo.over(out: out, heard: back) {
            if k < 800 { alone += 1 } else if after == nil { after = k - 800 }
        }
    }
    precondition(alone == 0, "its own voice stopped it \(alone) times")
    echo.begin()
    (alone, after) = (0, nil)
    for k in 0..<300 {
        let out = (0..<block).map { _ in noise() * 0.3 }
        line = Array((line + out).suffix(2000))
        let back = (0..<block).map { i in
            let at = 2000 - block + i - 120 + echo.later
            return 0.5 * line[at - 300] + 0.2 * line[at - 700] + noise() * 0.002 + (k >= 200 ? noise() * 0.25 : 0)
        }
        if echo.over(out: out, heard: back) {
            if k < 200 { alone += 1 } else if after == nil { after = k - 200 }
        }
    }
    precondition(echo.later == 120, "the sound comes back 120 later, not \(echo.later)")
    precondition(alone == 0, "later, its own voice stopped it \(alone) times")
    precondition((after ?? 99) < 20, "somebody over it was not heard")
    print("Skyberga voice self-test ok")
}

switch Array(CommandLine.arguments.dropFirst()) {
case ["--self-test"]:
    selfTest()
case []:
    let voice = Voice()
    let reader = Thread {
        while let line = readLine() {
            guard let data = line.data(using: .utf8),
                let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            else { continue }
            DispatchQueue.main.async {
                let op = json["op"] as? String, locale = json["locale"] as? String ?? "en-US"
                if op == "stop" { return voice.stop() }
                if op == "deaf" { return voice.deaf() }
                if op == "warm" { return voice.warm(locale) }
                guard let id = json["speechId"] as? String, let parts = json["parts"] as? [String]
                else { return }
                if op == "say" { voice.say(parts, speechId: id, locale: locale, listen: json["listen"] as? Bool ?? false) }
                if op == "more" { voice.more(parts, speechId: id, from: json["from"] as? Int ?? 0) }
            }
        }
        // The app is gone: its voice does not go on without it.
        DispatchQueue.main.async {
            voice.stop()
            exit(0)
        }
    }
    reader.start()
    RunLoop.main.run()
default:
    exit(1)
}
