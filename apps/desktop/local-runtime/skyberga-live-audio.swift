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

private enum AudioFailure: String, Error {
    case permission, unavailable, internalError
}

private func fail(_ failure: AudioFailure) -> Never {
    emit(["failure": failure.rawValue])
    exit(1)
}

private func voiceClientFormat(input: AVAudioFormat, output: AVAudioFormat) throws -> AVAudioFormat {
    guard input.channelCount > 0, input.sampleRate.isFinite, input.sampleRate > 0,
          output.channelCount > 0, output.sampleRate.isFinite, output.sampleRate > 0,
          let voice = AVAudioFormat(standardFormatWithSampleRate: input.sampleRate, channels: 1)
    else { throw AudioFailure.unavailable }
    return voice
}

private final class CaptureConverter {
    private static let maxPacketFrames = 16_000
    private let pcm16 = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000,
                                      channels: 1, interleaved: true)!
    private var inputFormat: AVAudioFormat?
    private var converter: AVAudioConverter?
    private var pending = 0.0
    private var tail: AVAudioPCMBuffer?

    func reset() {
        converter = nil
        pending = 0
        tail = nil
    }

    private func append(_ input: AVAudioPCMBuffer, from start: AVAudioFrameCount,
                        count: AVAudioFrameCount, to output: AVAudioPCMBuffer) -> Bool {
        let stride = Int(input.format.streamDescription.pointee.mBytesPerFrame)
        guard stride > 0, count <= input.frameLength - start,
              count <= output.frameCapacity - output.frameLength,
              let read = input.mutableAudioBufferList.pointee.mBuffers.mData,
              let write = output.mutableAudioBufferList.pointee.mBuffers.mData
        else { return false }
        write.advanced(by: Int(output.frameLength) * stride)
            .copyMemory(from: read.advanced(by: Int(start) * stride), byteCount: Int(count) * stride)
        output.frameLength += count
        return true
    }

    func convert(_ input: AVAudioPCMBuffer) throws -> AVAudioPCMBuffer? {
        let format = input.format
        guard input.frameLength > 0, format.sampleRate.isFinite, format.sampleRate > 0 else { return nil }
        guard format.channelCount == 1 else { throw AudioFailure.unavailable }
        if let inputFormat, !inputFormat.isEqual(format) { throw AudioFailure.unavailable }
        if converter == nil {
            inputFormat = format
            converter = AVAudioConverter(from: format, to: pcm16)
            converter?.primeMethod = .none
        }
        guard let converter else { throw AudioFailure.internalError }
        pending += Double(input.frameLength) * pcm16.sampleRate
        let due = floor(pending / format.sampleRate)
        guard due <= Double(Self.maxPacketFrames) else { throw AudioFailure.internalError }
        let frames = AVAudioFrameCount(due)
        guard let converted = AVAudioPCMBuffer(
            pcmFormat: pcm16, frameCapacity: max(1, frames)
        ) else { throw AudioFailure.internalError }
        let source: AVAudioPCMBuffer
        if let tail {
            let combined = UInt64(tail.frameLength) + UInt64(input.frameLength)
            guard Double(combined) <= format.sampleRate, combined <= UInt64(UInt32.max),
                  let joined = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(combined)),
                  append(tail, from: 0, count: tail.frameLength, to: joined),
                  append(input, from: 0, count: input.frameLength, to: joined)
            else { throw AudioFailure.internalError }
            source = joined
        } else {
            source = input
        }
        var offset: AVAudioFrameCount = 0
        var copyFailed = false
        let status = converter.convert(to: converted, error: nil) { requested, flag in
            let count = min(requested, source.frameLength - offset)
            guard count > 0 else {
                flag.pointee = .noDataNow
                return nil
            }
            if offset == 0 && count == source.frameLength {
                offset = count
                flag.pointee = .haveData
                return source
            }
            guard let chunk = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: count),
                  self.append(source, from: offset, count: count, to: chunk) else {
                copyFailed = true
                flag.pointee = .noDataNow
                return nil
            }
            offset += count
            flag.pointee = .haveData
            return chunk
        }
        if status == .error || copyFailed { throw AudioFailure.internalError }
        let remaining = source.frameLength - offset
        tail = nil
        if remaining > 0 {
            guard let next = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: remaining),
                  append(source, from: offset, count: remaining, to: next)
            else { throw AudioFailure.internalError }
            tail = next
        }
        converted.frameLength = min(converted.frameLength, frames)
        pending -= Double(converted.frameLength) * format.sampleRate
        return converted.frameLength > 0 ? converted : nil
    }
}

private final class AudioHost: @unchecked Sendable {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let captureSink = AVAudioSinkNode { _, _, _ in 0 }
    private let capture = CaptureConverter()
    private let queue = DispatchQueue(label: "mexerica.skyberga.live.audio")
    private let pcm24 = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24_000,
                                      channels: 1, interleaved: false)!
    /// Providers send an answer faster than it is spoken: two minutes of it may wait here.
    private static let maxQueuedFrames = 24_000 * 120
    private var muted = true
    private var epoch = 0
    private var playbackSerial = 0
    private var queuedFrames = 0
    private var voiced = false
    private var running = false
    private var receivedSample = false
    private var securePaused = false
    private var lastInput = ProcessInfo.processInfo.systemUptime

    func start() throws {
        guard AVCaptureDevice.default(for: .audio) != nil else { throw AudioFailure.unavailable }
        let input = engine.inputNode
        let output = engine.outputNode
        let mixer = engine.mainMixerNode

        do { try input.setVoiceProcessingEnabled(true) } catch { throw AudioFailure.unavailable }
        let voice = try voiceClientFormat(input: input.outputFormat(forBus: 0),
                                          output: output.outputFormat(forBus: 0))
        engine.attach(player)
        engine.attach(captureSink)
        engine.connect(input, to: captureSink, format: voice)
        engine.connect(player, to: mixer, format: pcm24)
        engine.connect(mixer, to: output, format: voice)
        guard input.outputFormat(forBus: 0).isEqual(output.inputFormat(forBus: 0)) else {
            throw AudioFailure.unavailable
        }
        // The player waits for this callback when it stops, so the callback never waits for the queue.
        input.installTap(onBus: 0, bufferSize: 1024, format: nil) { [weak self] buffer, _ in
            self?.queue.async { self?.record(buffer) }
        }
        do { try engine.start() } catch { throw AudioFailure.unavailable }
        queue.sync {
            running = true
            lastInput = ProcessInfo.processInfo.systemUptime
            emit(["opening": true])
            if receivedSample { emit(["sampleReady": true]) }
        }
    }

    private func record(_ input: AVAudioPCMBuffer) {
        if IsSecureEventInputEnabled() {
            pauseForSecureInput()
            return
        }
        guard !securePaused else { return }
        guard input.frameLength > 0 else { return }
        if muted && receivedSample {
            lastInput = ProcessInfo.processInfo.systemUptime
            return
        }
        let converted: AVAudioPCMBuffer?
        do { converted = try capture.convert(input) }
        catch { fail(error as? AudioFailure ?? .internalError) }
        guard let converted, let samples = converted.int16ChannelData?[0] else { return }
        lastInput = ProcessInfo.processInfo.systemUptime
        let count = Int(converted.frameLength)
        defer { samples.initialize(repeating: 0, count: count) }
        if !receivedSample {
            capture.reset()
            receivedSample = true
            if running { emit(["sampleReady": true]) }
            return
        }
        guard !muted else { return }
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
        defer { data.resetBytes(in: data.startIndex..<data.endIndex) }
        emit(["audio": data.base64EncodedString()])
    }

    private func flush(_ id: Int) {
        epoch = id
        player.stop()
        playbackSerial += 1
        queuedFrames = 0
        emit(["flushed": id])
    }

    private func pauseForSecureInput() {
        guard !securePaused else { return }
        securePaused = true
        muted = true
        capture.reset()
        flush(epoch)
        emit(["secure": true])
    }

    func observeInput() {
        queue.sync {
            if IsSecureEventInputEnabled() {
                pauseForSecureInput()
            } else if !securePaused && ProcessInfo.processInfo.systemUptime - lastInput > 3 {
                fail(.unavailable)
            }
        }
    }

    func control(_ message: [String: Any]) {
        queue.sync {
            if let id = message["flush"] as? Int, id >= epoch { flush(id) }
            if !securePaused, let mute = message["mute"] as? Bool {
                if mute && !muted { capture.reset() }
                muted = mute
            }
        }
    }

    func play(_ message: [String: Any]) {
        queue.sync {
            guard message["epoch"] as? Int == epoch,
                  !securePaused,
                  !IsSecureEventInputEnabled(),
                  let encoded = message["play"] as? String, encoded.count <= 64 * 1024,
                  var data = Data(base64Encoded: encoded) else { return }
            defer { data.resetBytes(in: data.startIndex..<data.endIndex) }
            let frames = data.count / 2
            guard frames > 0, data.count % 2 == 0, queuedFrames + frames <= Self.maxQueuedFrames,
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
    do { try host.start() }
    catch {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .denied, .restricted: fail(.permission)
        default: fail(error as? AudioFailure ?? .internalError)
        }
    }
    DispatchQueue.global(qos: .userInteractive).async { commands(3, host.control) }
    let privacy = DispatchSource.makeTimerSource(queue: .main)
    privacy.schedule(deadline: .now(), repeating: .milliseconds(25))
    privacy.setEventHandler { host.observeInput() }
    privacy.resume()
    DispatchQueue.global(qos: .userInitiated).async {
        commands(STDIN_FILENO, host.play)
        privacy.cancel()
        exit(0)
    }
}

private func selfTest() throws {
    let capture = CaptureConverter()
    guard let aggregateLayout = AVAudioChannelLayout(layoutTag: kAudioChannelLayoutTag_DiscreteInOrder | 9)
    else { throw AudioFailure.internalError }
    let aggregateFormat = AVAudioFormat(standardFormatWithSampleRate: 48_000, channelLayout: aggregateLayout)
    let outputFormat = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 2)!
    let voice = try voiceClientFormat(input: aggregateFormat, output: outputFormat)
    let commonMonoClock = voice.sampleRate == 48_000 && voice.channelCount == 1
    let input = AVAudioPCMBuffer(
        pcmFormat: voice,
        frameCapacity: 4800
    )!
    let emptyWaits = try capture.convert(input) == nil
    input.frameLength = 4800
    input.floatChannelData![0].initialize(repeating: 0.25, count: 4800)

    func isMonoSpeech(_ sample: AVAudioPCMBuffer?) -> Bool {
        guard let sample, sample.format.sampleRate == 16_000, sample.format.channelCount == 1,
              sample.format.commonFormat == .pcmFormatInt16, let samples = sample.int16ChannelData?[0]
        else { return false }
        return (0..<Int(sample.frameLength)).contains { samples[$0] != 0 }
    }

    func hasSignal(_ converter: CaptureConverter, _ input: AVAudioPCMBuffer) throws -> Bool {
        for _ in 0..<3 {
            if try isMonoSpeech(converter.convert(input)) { return true }
        }
        return false
    }

    let converted48 = try hasSignal(capture, input)
    let changed = AVAudioPCMBuffer(
        pcmFormat: try voiceClientFormat(input: outputFormat, output: aggregateFormat),
        frameCapacity: 4410
    )!
    changed.frameLength = 4410
    changed.floatChannelData![0].initialize(repeating: 0.25, count: 4410)
    let mismatchRejected: Bool
    do {
        _ = try capture.convert(changed)
        mismatchRejected = false
    } catch AudioFailure.unavailable { mismatchRejected = true }
    let converted441 = try hasSignal(CaptureConverter(), changed)
    let resumed = mismatchRejected && converted441
    func duration(_ format: AVAudioFormat, chunks: [AVAudioFrameCount]) throws -> (Int, Int, Int) {
        let converter = CaptureConverter()
        let input = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: chunks.max()!)!
        input.frameLength = input.frameCapacity
        input.floatChannelData![0].initialize(repeating: 0.25, count: Int(input.frameCapacity))
        var totalInput = 0
        var totalOutput = 0
        var firstOutput = 0
        for index in 0..<(chunks.count * 60) {
            let frames = chunks[index % chunks.count]
            input.frameLength = frames
            totalInput += Int(frames)
            let out = try converter.convert(input)
            let count = Int(out?.frameLength ?? 0)
            if index == 0 { firstOutput = count }
            totalOutput += count
        }
        return (firstOutput, totalOutput, Int(Double(totalInput) * 16_000 / format.sampleRate))
    }
    let duration48 = try duration(voice, chunks: [4800, 1024, 512])
    let duration441 = try duration(changed.format, chunks: [4410, 1024, 512, 441])
    let exactDuration = duration48.1 == duration48.2 && duration441.1 == duration441.2

    let privateCapture = CaptureConverter()
    func silenceAfterReset(_ input: AVAudioPCMBuffer) throws -> Bool {
        let signal = input.floatChannelData![0]
        signal.initialize(repeating: 0.8, count: Int(input.frameLength))
        let hadSignal = try hasSignal(privateCapture, input)
        privateCapture.reset()
        signal.initialize(repeating: 0, count: Int(input.frameLength))
        var hadSilence = false
        for _ in 0..<3 {
            guard let output = try privateCapture.convert(input), let samples = output.int16ChannelData?[0]
            else { continue }
            guard (0..<Int(output.frameLength)).allSatisfy({ abs(Int(samples[$0])) <= 1 })
            else { return false }
            hadSilence = true
        }
        return hadSignal && hadSilence
    }
    let cleanProbe = try silenceAfterReset(input)
    let cleanResume = try silenceAfterReset(input)
    let markerCapture = CaptureConverter()
    let marker = input.floatChannelData![0]
    marker.initialize(repeating: 0, count: Int(input.frameLength))
    marker.advanced(by: Int(input.frameLength) - 512).initialize(repeating: 0.8, count: 512)
    func markerPeak(_ sample: AVAudioPCMBuffer?) -> Int {
        guard let sample, let values = sample.int16ChannelData?[0] else { return 0 }
        return (0..<Int(sample.frameLength)).map { abs(Int(values[$0])) }.max() ?? 0
    }
    let endMarkerPeak = try markerPeak(markerCapture.convert(input))
    marker.initialize(repeating: 0, count: Int(input.frameLength))
    let nextMarkerPeak = try markerPeak(markerCapture.convert(input))

    let aggregate = AVAudioPCMBuffer(pcmFormat: aggregateFormat, frameCapacity: 480)!
    aggregate.frameLength = 480
    let aggregateRejected: Bool
    do {
        _ = try CaptureConverter().convert(aggregate)
        aggregateRejected = false
    } catch AudioFailure.unavailable { aggregateRejected = true }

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
    emit(["audibleBefore": audible, "silentAfter": silent, "bargeInMs": elapsed,
          "commonMonoClock": commonMonoClock, "emptyWaits": emptyWaits, "converted48": converted48,
          "converted441": converted441, "resumed": resumed, "aggregateRejected": aggregateRejected,
          "first48Frames": duration48.0, "first441Frames": duration441.0,
          "total48Frames": duration48.1, "expected48Frames": duration48.2,
          "total441Frames": duration441.1, "expected441Frames": duration441.2,
          "exactDuration": exactDuration, "cleanProbe": cleanProbe, "cleanResume": cleanResume,
          "endMarkerPeak": endMarkerPeak, "nextMarkerPeak": nextMarkerPeak])
    if !audible || !silent || elapsed > 50 || !commonMonoClock || !emptyWaits ||
        !converted48 || !converted441 || !resumed || !aggregateRejected || !exactDuration ||
        !cleanProbe || !cleanResume || max(endMarkerPeak, nextMarkerPeak) < 8_000 { exit(1) }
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
                if granted { startAudio() } else { fail(.permission) }
            }
        }
    case .denied, .restricted: fail(.permission)
    @unknown default: fail(.internalError)
    }
}
dispatchMain()
