// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import AVFoundation
import Carbon
import Foundation

private let output = FileHandle.standardOutput
private let outQueue = DispatchQueue(label: "mexerica.skyberga.live.audio.output")
private func emit(_ object: [String: Any]) {
    guard var data = try? JSONSerialization.data(withJSONObject: object) else { return }
    data.append(10)
    outQueue.sync { try? output.write(contentsOf: data) }
}

private final class AudioHost: @unchecked Sendable {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let queue = DispatchQueue(label: "mexerica.skyberga.live.audio")
    private let pcm16 = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000,
                                      channels: 1, interleaved: true)!
    private let pcm24 = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24_000,
                                      channels: 1, interleaved: false)!
    private var muted = true
    private var epoch = 0
    private var playbackSerial = 0
    private var queuedFrames = 0
    private var voiced = false

    func start() throws {
        let input = engine.inputNode
        try input.setVoiceProcessingEnabled(true)
        let format = input.outputFormat(forBus: 0)
        guard let converter = AVAudioConverter(from: format, to: pcm16) else {
            throw NSError(domain: "SkybergaLiveAudio", code: 1)
        }
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: pcm24)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            self?.record(buffer, converter: converter)
        }
        try engine.start()
    }

    private func record(_ input: AVAudioPCMBuffer, converter: AVAudioConverter) {
        queue.sync {
            if IsSecureEventInputEnabled() {
                if !muted { muted = true; flush(epoch); emit(["secure": true]) }
                return
            }
            guard !muted, let converted = AVAudioPCMBuffer(
                pcmFormat: pcm16, frameCapacity: AVAudioFrameCount(Double(input.frameLength) *
                                                                                        pcm16.sampleRate /
                                                                                        input.format.sampleRate + 32)
            ) else { return }
            var supplied = false
            let status = converter.convert(to: converted, error: nil) { _, flag in
                flag.pointee = supplied ? .noDataNow : .haveData
                if supplied { return nil }
                supplied = true
                return input
            }
            guard status != .error, let samples = converted.int16ChannelData?[0],
                  converted.frameLength > 0 else { return }
            let count = Int(converted.frameLength)
            var energy = 0.0
            for index in 0..<count {
                let value = Double(samples[index]) / 32768
                energy += value * value
            }
            let speech = energy / Double(count) > 0.0025
            if speech && !voiced && queuedFrames > 0 {
                player.stop()
                playbackSerial += 1
                queuedFrames = 0
                emit(["voice": true])
            }
            voiced = speech
            var data = Data(bytes: samples, count: count * 2)
            defer {
                data.resetBytes(in: data.startIndex..<data.endIndex)
                samples.initialize(repeating: 0, count: count)
            }
            emit(["audio": data.base64EncodedString()])
        }
    }

    private func flush(_ id: Int) {
        epoch = id
        player.stop()
        playbackSerial += 1
        queuedFrames = 0
        emit(["flushed": id])
    }

    func observeSecureInput() {
        queue.sync {
            if IsSecureEventInputEnabled() && (!muted || queuedFrames > 0) {
                muted = true
                flush(epoch)
                emit(["secure": true])
            }
        }
    }

    func control(_ message: [String: Any]) {
        queue.sync {
            if let id = message["flush"] as? Int, id >= epoch { flush(id) }
            if let mute = message["mute"] as? Bool { muted = mute }
        }
    }

    func play(_ message: [String: Any]) {
        queue.sync {
            guard message["epoch"] as? Int == epoch,
                  !IsSecureEventInputEnabled(),
                  let encoded = message["play"] as? String, encoded.count <= 64 * 1024,
                  var data = Data(base64Encoded: encoded) else { return }
            defer { data.resetBytes(in: data.startIndex..<data.endIndex) }
            let frames = data.count / 2
            guard frames > 0, data.count % 2 == 0, queuedFrames + frames <= 7_200,
                  let buffer = AVAudioPCMBuffer(pcmFormat: pcm24, frameCapacity: UInt32(frames)),
                  let samples = buffer.floatChannelData?[0] else { return }
            buffer.frameLength = UInt32(frames)
            data.withUnsafeBytes { bytes in
                for index in 0..<frames {
                    samples[index] = Float(Int16(littleEndian: bytes.loadUnaligned(fromByteOffset: index * 2, as: Int16.self))) / 32768
                }
            }
            if !player.isPlaying { player.play() }
            let id = epoch
            let serial = playbackSerial
            queuedFrames += frames
            player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
                guard let self else { return }
                self.queue.async {
                    guard serial == self.playbackSerial else { return }
                    self.queuedFrames = max(0, self.queuedFrames - frames)
                    if self.queuedFrames == 0 { emit(["drained": id]) }
                }
            }
        }
    }
}

private func commands(_ fd: Int32, _ receive: ([String: Any]) -> Void) {
    guard let file = fdopen(fd, "r") else { exit(1) }
    var line: UnsafeMutablePointer<CChar>?
    var capacity = 0
    defer { free(line); fclose(file) }
    while getline(&line, &capacity, file) > 0 {
        guard let line, strlen(line) <= 64 * 1024,
              let message = try? JSONSerialization.jsonObject(with: Data(bytes: line, count: strlen(line))) as? [String: Any]
        else { continue }
        receive(message)
    }
}

private func startAudio() {
    let host = AudioHost()
    do { try host.start() } catch { emit(["denied": true]); exit(1) }
    DispatchQueue.global(qos: .userInteractive).async { commands(3, host.control) }
    let privacy = DispatchSource.makeTimerSource(queue: .main)
    privacy.schedule(deadline: .now(), repeating: .milliseconds(25))
    privacy.setEventHandler { host.observeSecureInput() }
    privacy.resume()
    emit(["ready": true])
    DispatchQueue.global(qos: .userInitiated).async {
        commands(STDIN_FILENO, host.play)
        privacy.cancel()
        exit(0)
    }
}

private func selfTest() throws {
    let engine = AVAudioEngine()
    let player = AVAudioPlayerNode()
    let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: format)
    try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: 128)
    try engine.start()
    let tone = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4096)!
    tone.frameLength = 4096
    tone.floatChannelData![0].initialize(repeating: 0.25, count: 4096)
    let rendered = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 128)!
    player.scheduleBuffer(tone)
    player.play()
    _ = try engine.renderOffline(128, to: rendered)
    let audible = (0..<Int(rendered.frameLength)).contains { rendered.floatChannelData![0][$0] != 0 }
    let start = ProcessInfo.processInfo.systemUptime
    player.stop()
    let elapsed = (ProcessInfo.processInfo.systemUptime - start) * 1000
    _ = try engine.renderOffline(128, to: rendered)
    let silent = (0..<Int(rendered.frameLength)).allSatisfy { rendered.floatChannelData![0][$0] == 0 }
    emit(["audibleBefore": audible, "silentAfter": silent, "bargeInMs": elapsed])
    if !audible || !silent || elapsed > 50 { exit(1) }
}
if CommandLine.arguments.dropFirst().first == "--self-test" {
    try selfTest()
    exit(0)
}

DispatchQueue.main.async {
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: startAudio()
    case .notDetermined:
        AVCaptureDevice.requestAccess(for: .audio) { granted in
            DispatchQueue.main.async {
                if granted { startAudio() } else { emit(["denied": true]); exit(1) }
            }
        }
    default: emit(["denied": true]); exit(1)
    }
}
dispatchMain()
