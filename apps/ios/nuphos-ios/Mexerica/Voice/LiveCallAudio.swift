import AVFoundation

/// The call's microphone and speaker, with the system's echo cancellation on the iPhone and the car's audio
/// in CarPlay (`LiveCallAudioProfile`). The microphone goes out as 16-bit 24 kHz mono in frames of 40 ms; the
/// Bot's voice plays in order and each frame says when it was heard. Nothing is written to disk or logged.
nonisolated final class LiveCallAudio: @unchecked Sendable {
    static let sampleRate = 24_000.0

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let lock = NSLock()
    private var pending = Data()
    private var muted = false
    private var running = false
    private let fromCar: Bool
    private var profile = LiveCallAudioProfile.phone
    /// The Bot's frames queued and not yet heard, and when the last of them was.
    private var voices = 0
    private var voiceEnded: UInt64?
    /// Moves on every interruption, so a frame dropped by it never counts as heard.
    private var generation = 0
    private var observers: [NSObjectProtocol] = []
    private let wire = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: sampleRate, channels: 1, interleaved: true)!
    private let playback = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1, interleaved: false)!

    init(fromCar: Bool = false) { self.fromCar = fromCar }

    func setMuted(_ value: Bool) { lock.withLock { muted = value } }

    /// Opens the microphone and speaker. `onFrame` runs on the audio thread; `onFailure` when the audio stops by
    /// itself mid-call. A start that fails part way undoes what it set up and throws, so the call can say why.
    func start(onFrame: @escaping @Sendable (Data) -> Void, onFailure: @escaping @Sendable () -> Void) throws {
        let session = AVAudioSession.sharedInstance()
        var activated = false
        var tapped = false
        do {
            let routeIsCar = session.currentRoute.outputs.contains { $0.portType == .carAudio }
            let profile = LiveCallAudioProfile.pick(fromCar: fromCar, routeIsCar: routeIsCar)
            lock.withLock { self.profile = profile }
            if profile.voiceChat {
                var options: AVAudioSession.CategoryOptions = [.defaultToSpeaker]
                if #available(iOS 26, *) { options.insert(.allowBluetoothHFP) }
                try session.setCategory(.playAndRecord, mode: .voiceChat, options: options)
            } else {
                try session.setCategory(.playAndRecord, mode: .default, options: [])
            }
            try session.setActive(true)
            activated = true

            let input = engine.inputNode
            if profile.voiceProcessing { try input.setVoiceProcessingEnabled(true) }
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0, let converter = AVAudioConverter(from: format, to: wire) else {
                throw CocoaError(.featureUnsupported)
            }
            if player.engine == nil { engine.attach(player) }
            engine.connect(player, to: engine.mainMixerNode, format: playback)
            let wire = wire
            input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
                guard let self, let pcm = Self.convert(buffer, with: converter, to: wire) else { return }
                for frame in self.collect(pcm) { onFrame(frame) }
            }
            tapped = true
            engine.prepare()
            try engine.start()
            player.play()
            lock.withLock { running = true }
            let center = NotificationCenter.default
            observers = [
                center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
                    guard let self, self.lock.withLock({ self.running }) else { return }
                    do { try self.engine.start(); self.player.play() } catch { onFailure() }
                },
                // A phone call or another app took the audio: the call cannot hear or speak any more.
                center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { note in
                    let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
                    if type == AVAudioSession.InterruptionType.began.rawValue { onFailure() }
                },
            ]
        } catch {
            if tapped { engine.inputNode.removeTap(onBus: 0) }
            player.stop()
            engine.stop()
            if activated { try? session.setActive(false, options: .notifyOthersOnDeactivation) }
            throw error
        }
    }

    /// Plays one frame of 16-bit 24 kHz mono after what is queued; `heard` gets its length in ms once it played.
    func play(_ pcm: Data, heard: @escaping @Sendable (Int) -> Void) {
        let frames = pcm.count / 2
        guard frames > 0, lock.withLock({ running }),
              let buffer = AVAudioPCMBuffer(pcmFormat: playback, frameCapacity: AVAudioFrameCount(frames)),
              let channel = buffer.floatChannelData?[0] else { return }
        buffer.frameLength = AVAudioFrameCount(frames)
        pcm.withUnsafeBytes { raw in
            let samples = raw.bindMemory(to: Int16.self)
            for index in 0..<frames { channel[index] = Float(Int16(littleEndian: samples[index])) / 32768 }
        }
        let asked = lock.withLock { () -> Int in
            voices += 1
            return generation
        }
        let ms = frames * 1000 / Int(Self.sampleRate)
        player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            guard let self, self.lock.withLock({ self.played(asked) }) else { return }
            heard(ms)
        }
        if !player.isPlaying { player.play() }
    }

    /// Stops the Bot's voice at once and drops what was queued.
    func interrupt() {
        guard lock.withLock({ running }) else { return }
        lock.withLock {
            generation += 1
            voices = 0
            voiceEnded = DispatchTime.now().uptimeNanoseconds
        }
        player.stop()
        player.play()
    }

    /// Closes the microphone and speaker and gives the audio back to other apps.
    func stop() {
        let wasRunning = lock.withLock { () -> Bool in
            let was = running
            running = false
            pending = Data()
            generation += 1
            voices = 0
            voiceEnded = nil
            return was
        }
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
        observers = []
        guard wasRunning else { return }
        engine.inputNode.removeTap(onBus: 0)
        player.stop()
        engine.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    /// One frame of the Bot's voice was heard; false for one an interruption dropped. Called under the lock.
    private func played(_ asked: Int) -> Bool {
        guard generation == asked else { return false }
        voices = max(0, voices - 1)
        if voices == 0 { voiceEnded = DispatchTime.now().uptimeNanoseconds }
        return true
    }

    private func collect(_ pcm: Data) -> [Data] {
        lock.withLock {
            let sinceVoice = voiceEnded.map { Int((DispatchTime.now().uptimeNanoseconds &- $0) / 1_000_000) }
            guard running, !muted, profile.listens(speaking: voices > 0, msSinceVoice: sinceVoice) else { pending = Data(); return [] }
            pending.append(pcm)
            var frames: [Data] = []
            while pending.count >= LiveCallAppMessage.frameBytes {
                frames.append(Data(pending.prefix(LiveCallAppMessage.frameBytes)))
                pending = Data(pending.dropFirst(LiveCallAppMessage.frameBytes))
            }
            return frames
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
