import AVFoundation

/// The call's microphone and speaker, with the system's echo cancellation. The microphone is sent as
/// 16-bit 24 kHz mono in pieces of about 60 ms; the model's voice is played in order as it arrives.
/// Nothing is written to disk or logged.
nonisolated final class LiveCallAudio: @unchecked Sendable {
    static let sampleRate = 24_000.0
    /// About 60 ms of 16-bit mono audio.
    private static let chunkBytes = 2880

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let lock = NSLock()
    private var pending = Data()
    private var scheduled = 0
    private var muted = false
    private var running = false
    private let wire = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: sampleRate, channels: 1, interleaved: true)!
    private let playback = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1, interleaved: false)!

    var isPlaying: Bool { lock.withLock { scheduled > 0 } }

    func setMuted(_ value: Bool) { lock.withLock { muted = value } }

    /// Opens the microphone and speaker. `onChunk` runs on the audio thread. A start that fails part way
    /// undoes what it set up: the tap, the engine and the audio session.
    func start(onChunk: @escaping @Sendable (Data) -> Void) throws {
        let session = AVAudioSession.sharedInstance()
        var activated = false
        var tapped = false
        do {
            var options: AVAudioSession.CategoryOptions = [.defaultToSpeaker]
            if #available(iOS 26, *) { options.insert(.allowBluetoothHFP) }
            try session.setCategory(.playAndRecord, mode: .voiceChat, options: options)
            try session.setActive(true)
            activated = true

            let input = engine.inputNode
            try input.setVoiceProcessingEnabled(true)
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0, let converter = AVAudioConverter(from: format, to: wire) else {
                throw CocoaError(.featureUnsupported)
            }
            if player.engine == nil { engine.attach(player) }
            engine.connect(player, to: engine.mainMixerNode, format: playback)
            let wire = wire
            input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
                guard let self, let pcm = Self.convert(buffer, with: converter, to: wire) else { return }
                for chunk in self.collect(pcm) { onChunk(chunk) }
            }
            tapped = true
            engine.prepare()
            try engine.start()
            lock.withLock { running = true }
        } catch {
            if tapped { engine.inputNode.removeTap(onBus: 0) }
            player.stop()
            engine.stop()
            if activated { try? session.setActive(false, options: .notifyOthersOnDeactivation) }
            throw error
        }
    }

    /// Plays 16-bit 24 kHz mono audio after what is already queued.
    func play(_ pcm: Data) {
        let frames = pcm.count / 2
        guard frames > 0, lock.withLock({ running }),
              let buffer = AVAudioPCMBuffer(pcmFormat: playback, frameCapacity: AVAudioFrameCount(frames)),
              let channel = buffer.floatChannelData?[0] else { return }
        buffer.frameLength = AVAudioFrameCount(frames)
        pcm.withUnsafeBytes { raw in
            let samples = raw.bindMemory(to: Int16.self)
            for index in 0..<frames { channel[index] = Float(Int16(littleEndian: samples[index])) / 32768 }
        }
        lock.withLock { scheduled += 1 }
        player.scheduleBuffer(buffer) { [weak self] in
            guard let self else { return }
            self.lock.withLock { self.scheduled = max(0, self.scheduled - 1) }
        }
        if !player.isPlaying { player.play() }
    }

    /// Stops the model's voice at once and drops what was queued.
    func interrupt() {
        guard lock.withLock({ running }) else { return }
        player.stop()
        lock.withLock { scheduled = 0 }
    }

    /// Closes the microphone and speaker and gives the audio back to other apps.
    func stop() {
        let wasRunning = lock.withLock { () -> Bool in
            let was = running
            running = false
            pending = Data()
            scheduled = 0
            return was
        }
        guard wasRunning else { return }
        engine.inputNode.removeTap(onBus: 0)
        player.stop()
        engine.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func collect(_ pcm: Data) -> [Data] {
        lock.withLock {
            guard running, !muted else { pending = Data(); return [] }
            pending.append(pcm)
            var chunks: [Data] = []
            while pending.count >= Self.chunkBytes {
                chunks.append(pending.prefix(Self.chunkBytes))
                pending = Data(pending.dropFirst(Self.chunkBytes))
            }
            return chunks
        }
    }

    private static func convert(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter, to format: AVAudioFormat) -> Data? {
        let ratio = format.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
        var given = false
        var error: NSError?
        let status = converter.convert(to: out, error: &error) { _, state in
            if given { state.pointee = .noDataNow; return nil }
            given = true
            state.pointee = .haveData
            return buffer
        }
        guard status != .error, out.frameLength > 0, let samples = out.int16ChannelData?[0] else { return nil }
        return Data(bytes: samples, count: Int(out.frameLength) * 2)
    }
}
