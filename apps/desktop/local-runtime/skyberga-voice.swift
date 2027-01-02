// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga's spoken reply, with a voice installed on this Mac. Nothing leaves it or is recorded.
//
// One line of JSON per message. In: warm (`locale`: get ready, in silence), say (`speechId`, `locale`
// and `parts`, said one after the other), more (`speechId`, `from` and the `parts` that go on) and stop. Out, for each part: start (the voice began it), end, or cancelled (it was stopped, or
// never began); and error, when this Mac has no voice for the language.
import AVFoundation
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

/// Everything here runs on the main queue.
private final class Voice: NSObject, AVSpeechSynthesizerDelegate {
    private let synthesizer = AVSpeechSynthesizer()
    /// The first sound of a helper takes about a second to come out. A silent word goes before it,
    /// so `start` is told with the voice and not ahead of it.
    private var cold = true
    private var voice: AVSpeechSynthesisVoice?
    private var locale = ""
    private var waiting: [(utterance: AVSpeechUtterance, speechId: String, part: Int)] = []

    override init() {
        super.init()
        synthesizer.delegate = self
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
        if cold, let voice {
            cold = false
            let silent = AVSpeechUtterance(string: "a")
            silent.voice = voice
            silent.volume = 0
            synthesizer.speak(silent)
        }
    }

    func say(_ parts: [String], speechId: String, locale: String) {
        stop()
        warm(locale)
        guard voice != nil else { return emit(["type": "error", "speechId": speechId]) }
        more(parts, speechId: speechId, from: 0)
    }

    /// Goes on with what is being said, with no gap: the next parts are already in line.
    func more(_ parts: [String], speechId: String, from: Int) {
        for (part, text) in parts.enumerated() {
            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = voice
            waiting.append((utterance, speechId, from + part))
            synthesizer.speak(utterance)
        }
    }

    /// Parts that never began are told as cancelled too: nobody waits for a start that never comes.
    func stop() {
        let left = waiting
        waiting = []
        guard !left.isEmpty else { return }
        synthesizer.stopSpeaking(at: .immediate)
        for item in left { tell("cancelled", item.speechId, item.part) }
    }

    private func tell(_ type: String, _ speechId: String, _ part: Int) {
        emit(["type": type, "speechId": speechId, "part": part])
    }

    private func heard(_ type: String, _ utterance: AVSpeechUtterance, over: Bool) {
        DispatchQueue.main.async { [self] in
            guard let index = waiting.firstIndex(where: { $0.utterance === utterance }) else { return }
            let item = waiting[index]
            if over { waiting.remove(at: index) }
            tell(type, item.speechId, item.part)
        }
    }

    func speechSynthesizer(_: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
        heard("start", utterance, over: false)
    }
    func speechSynthesizer(_: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        heard("end", utterance, over: true)
    }
    func speechSynthesizer(_: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        heard("cancelled", utterance, over: true)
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
                if op == "warm" { return voice.warm(locale) }
                guard let id = json["speechId"] as? String, let parts = json["parts"] as? [String]
                else { return }
                if op == "say" { voice.say(parts, speechId: id, locale: locale) }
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
