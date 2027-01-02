// A microphone with or without the Mac's echo cancelling, its volume and what Apple writes of it.
import AVFoundation
import Speech
let cancels = CommandLine.arguments[1] == "eco"
func say(_ o: [String: Any]) { var d = try! JSONSerialization.data(withJSONObject: o); d.append(10); FileHandle.standardOutput.write(d) }
func now() -> Int { Int(Date().timeIntervalSince1970 * 1000) }
let engine = AVAudioEngine(), input = engine.inputNode
if cancels {
    do { try input.setVoiceProcessingEnabled(true) } catch { say(["erro": "\(error)"]); exit(1) }
    input.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: .min)
    input.isVoiceProcessingAGCEnabled = false
}
let f = input.outputFormat(forBus: 0)
say(["formato": "\(f)", "saida": "\(engine.outputNode.inputFormat(forBus: 0))"])
let mono = AVAudioFormat(standardFormatWithSampleRate: f.sampleRate, channels: 1)!
let hop = 20.0
let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "pt-BR"))!
var request: SFSpeechAudioBufferRecognitionRequest?, task: SFSpeechRecognitionTask?, turn = 0
var sum = 0.0, count = 0.0, levels: [Int] = []
func open() {
    turn += 1; let mine = turn; task?.cancel()
    let r = SFSpeechAudioBufferRecognitionRequest(); r.requiresOnDeviceRecognition = true; r.shouldReportPartialResults = true; r.contextualStrings = ["pare", "para", "chega", "obrigado"]
    request = r
    task = recognizer.recognitionTask(with: r) { a, e in
        guard mine == turn else { return }
        if let a { say(["t": now(), "texto": a.bestTranscription.formattedString, "final": a.isFinal]) }
        if e != nil || a?.isFinal == true { DispatchQueue.main.async { if mine == turn { open() } } }
    }
}
let keep = AVAudioSinkNode { _, _, _ in 0 }
if cancels { engine.attach(keep); engine.connect(input, to: keep, format: mono); engine.connect(engine.mainMixerNode, to: engine.outputNode, format: mono) }
input.installTap(onBus: 0, bufferSize: 1024, format: cancels ? nil : f) { b, _ in
    let m = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: b.frameLength)!; m.frameLength = b.frameLength
    let p = b.floatChannelData![0], step = b.format.isInterleaved ? Int(b.format.channelCount) : 1
    for i in 0..<Int(b.frameLength) { let v = p[i * step]; m.floatChannelData![0][i] = v; sum += Double(v * v); count += 1
        if count >= f.sampleRate / hop { levels.append(Int(10 * log10(sum / count + 1e-12))); sum = 0; count = 0 } }
    if !levels.isEmpty { say(["t": now(), "db": levels, "n": Int(b.frameLength)]); levels = [] }
    request?.append(m)
}
open()
do { try engine.start() } catch { say(["erro": "\(error)"]); exit(1) }
say(["pronto": now()])
Thread { while let l = readLine() { if l == "novo" { DispatchQueue.main.async { open() } } }; exit(0) }.start()
RunLoop.main.run()
