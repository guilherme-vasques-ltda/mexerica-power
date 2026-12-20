import AVFoundation

/// The call's microphone and speaker, with the system's echo cancellation on the iPhone and the car's audio
/// in CarPlay (`LiveCallAudioProfile`). The microphone goes out as 16-bit 24 kHz mono in frames of 40 ms; the
/// Bot's voice plays in order and each frame says when it was heard. Nothing is written to disk or logged.
nonisolated final class LiveCallAudio: @unchecked Sendable {
    static let sampleRate = 24_000.0
    enum Failure: Error { case interruption, configuration, format, route, routeUnavailable, playback, input(LiveCallInputStartup.Problem) }

    private typealias HardwareRoute = CarPlayAudioRoute<AVAudioSession.Port>
    private typealias HardwareFormat = (input: AudioFormat, output: AudioFormat)
    private struct AudioFormat: Equatable, Sendable {
        let rate: Double
        let channels: AVAudioChannelCount
        let encoding: Int
        let interleaved: Bool

        init(_ format: AVAudioFormat) {
            rate = format.sampleRate
            channels = format.channelCount
            encoding = Int(format.commonFormat.rawValue)
            interleaved = format.isInterleaved
        }
    }

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let lock = NSLock()
    private var inputFrames = LiveCallInputFrames()
    private var inputStartup = LiveCallInputStartup()
    private var muted = false
    private var validity = CarPlayAudioValidity()
    private var running: Bool { validity.running }
    private var invalidated: Bool { !validity.valid }
    private var routeChecks = 0
    private var voiceQueuedDuringCheck = false
    private var resumedCarAudio = false
    private var hardwareCheck: HardwareFormat?
    private let fromCar: Bool
    private var profile = LiveCallAudioProfile.phone
    /// The Bot's frames queued and not yet heard, and when the last of them was.
    private var outputQueue = LiveCallOutputQueue()
    private var voiceEnded: UInt64?
    /// Moves on every interruption, so a frame dropped by it never counts as heard.
    private var generation = 0
    private var observers: [NSObjectProtocol] = []
    private var interruptionObserver: NSObjectProtocol?
    private var interrupted = false
    private var sessionActive = false
    private var expectedCarRoute: HardwareRoute?
    private let wire = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: sampleRate, channels: 1, interleaved: true)!
    private let playback = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1, interleaved: false)!

    init(fromCar: Bool = false) { self.fromCar = fromCar }

    func setMuted(_ value: Bool) {
        lock.withLock {
            muted = value
            if value { inputFrames.reset() }
        }
    }

    @MainActor
    func usesCarOutput() -> Bool {
        fromCar || Self.hardwareRoute().outputs.contains(.carAudio)
    }

    @MainActor
    func prepare(onCarRoute: () -> Void, onInterruption: @escaping @Sendable () -> Void) async throws {
        let session = AVAudioSession.sharedInstance()
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification, object: nil, queue: nil
        ) { [weak self] note in
            let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard type == AVAudioSession.InterruptionType.began.rawValue, let self else { return }
            if self.invalidate(interruption: true) { onInterruption() }
        }
        let carBeforeActivation = usesCarOutput()
        if carBeforeActivation { onCarRoute() }
        try session.setCategory(.playAndRecord, mode: .default, options: [])
        try checkCarAudio()
        try session.setActive(true)
        sessionActive = true
        try checkCarAudio()
        var preferred = session.availableInputs?.first { $0.portType == .carAudio }
        let profile = LiveCallAudioProfile.pick(fromCar: fromCar, routeIsCar: carBeforeActivation || usesCarOutput())
        if profile.voiceChat {
            var options: AVAudioSession.CategoryOptions = [.defaultToSpeaker]
            if #available(iOS 26, *) { options.insert(.allowBluetoothHFP) }
            try session.setCategory(.playAndRecord, mode: .voiceChat, options: options)
            try checkCarAudio()
            return
        }
        if !carBeforeActivation { onCarRoute() }
        let deadline = ContinuousClock.now + .seconds(4)
        if Self.hardwareRoute().waitForOutputBeforeSelection(car: .carAudio, inputOffered: preferred != nil) {
            _ = try await waitForCarRoute(until: deadline) { $0.outputs.contains(.carAudio) }
            preferred = session.availableInputs?.first { $0.portType == .carAudio }
        }
        if let preferred, Self.hardwareRoute().shouldPreferInput(car: .carAudio, inputOffered: true) {
            try checkCarAudio()
            try session.setPreferredInput(preferred)
        }
        let needsCarInput = preferred != nil
        expectedCarRoute = try await waitForCarRoute(until: deadline) {
            $0.canStart(car: .carAudio, requiresCarInput: needsCarInput)
        }
    }

    private func checkCarAudio() throws {
        try Task.checkCancellation()
        if lock.withLock({ invalidated }) { throw invalidationFailure }
    }

    private var invalidationFailure: Failure { lock.withLock { interrupted ? .interruption : .configuration } }

    @MainActor
    private func waitForCarRoute(until deadline: ContinuousClock.Instant,
                                 _ matches: (HardwareRoute) -> Bool) async throws -> HardwareRoute {
        while true {
            try checkCarAudio()
            let route = Self.hardwareRoute()
            switch HardwareRoute.readiness(matches: matches(route), beforeDeadline: ContinuousClock.now < deadline) {
            case .ready: return route
            case .unavailable: throw Failure.routeUnavailable
            case .wait: try await Task.sleep(until: min(deadline, .now + .milliseconds(50)), clock: .continuous)
            }
        }
    }

    /// Opens the microphone and speaker. `onFrame` runs on the audio thread; `onFailure` when the audio stops by
    /// itself mid-call. A start that fails part way undoes what it set up and throws, so the call can say why.
    @MainActor
    func start(attempt: CarPlayAttempt?, onFrame: @escaping @Sendable (Data, Bool) -> Void,
               onFailure: @escaping @Sendable (Failure) -> Void) throws {
        var tapped = false
        do {
            let routeIsCar = expectedCarRoute != nil
            let profile = LiveCallAudioProfile.pick(fromCar: fromCar, routeIsCar: routeIsCar)
            lock.withLock { self.profile = profile }
            if profile == .car {
                attempt?.route(Self.carRoute())
            }
            let route = expectedCarRoute
            if profile == .car {
                try checkCarAudio()
                guard let route, route == Self.hardwareRoute() else { throw Failure.route }
            }

            let input = engine.inputNode
            if profile.voiceProcessing { try input.setVoiceProcessingEnabled(true) }
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0, let converter = AVAudioConverter(from: format, to: wire) else {
                throw CocoaError(.featureUnsupported)
            }
            if player.engine == nil { engine.attach(player) }
            engine.connect(player, to: engine.mainMixerNode, format: playback)
            let wire = wire
            if profile == .car { try checkCarAudio() }
            input.installTap(onBus: 0, bufferSize: 2048, format: format) { @Sendable [weak self] buffer, _ in
                guard let self else { return }
                guard self.observeInput() else { return }
                guard let pcm = Self.convert(buffer, with: converter, to: wire) else { return }
                let (frames, suppressed) = self.collect(pcm)
                for frame in frames {
                    if profile == .car, !self.lock.withLock({ self.running && !self.invalidated && self.routeChecks == 0 && !self.muted }) { break }
                    onFrame(frame, suppressed)
                }
            }
            tapped = true
            engine.prepare()
            if profile == .car { try checkCarAudio() }
            try engine.start()
            if let route, route != Self.hardwareRoute() { throw Failure.route }
            if profile == .car { try checkCarAudio() }
            player.play()
            guard lock.withLock({ validity.start() }) else { throw invalidationFailure }
            let formatSignature = route.map { _ in
                (input: AudioFormat(format), output: AudioFormat(engine.outputNode.outputFormat(forBus: 0)))
            }
            hardwareCheck = formatSignature
            let verifyRoute: @Sendable () -> Void = { [weak self] in
                guard let self, let route, let formatSignature, self.requestRouteCheck() else { return }
                Task { @MainActor in self.verify(route, format: formatSignature, onFailure: onFailure) }
            }
            let center = NotificationCenter.default
            observers = [
                center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
                    guard let self else { return }
                    if profile == .car {
                        verifyRoute()
                    } else if self.lock.withLock({ self.running }) {
                        do { try self.engine.start(); self.player.play() } catch { onFailure(.configuration) }
                    }
                },
            ]
            if profile == .car {
                observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { _ in
                    verifyRoute()
                })
                verifyRoute()
            }
        } catch {
            attempt?.route(Self.carRoute())
            removeObservers()
            if tapped { engine.inputNode.removeTap(onBus: 0) }
            player.stop()
            engine.stop()
            lock.withLock { validity.stop() }
            releaseSession()
            throw error
        }
    }

    static func carRoute() -> CarPlayAttempt.Route {
        let route = hardwareRoute()
        return .init(inputs: route.inputs.map(port), outputs: route.outputs.map(port))
    }

    private static func hardwareRoute() -> HardwareRoute {
        let route = AVAudioSession.sharedInstance().currentRoute
        return HardwareRoute(inputs: route.inputs.map(\.portType), outputs: route.outputs.map(\.portType))
    }

    private static func port(_ type: AVAudioSession.Port) -> CarPlayAttempt.Port {
        switch type {
        case .carAudio: .carAudio
        case .builtInMic, .builtInSpeaker, .builtInReceiver: .builtIn
        case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE: .bluetooth
        case .headphones, .headsetMic, .lineIn, .lineOut: .wired
        case .usbAudio: .usb
        case .airPlay: .airPlay
        default: .other
        }
    }

    private func invalidate(interruption: Bool = false) -> Bool {
        lock.withLock {
            guard validity.invalidate() else { return false }
            interrupted = interruption
            inputFrames.reset()
            generation += 1
            outputQueue = LiveCallOutputQueue()
            return true
        }
    }

    private func requestRouteCheck() -> Bool {
        lock.withLock {
            guard running, !invalidated else { return false }
            routeChecks += 1
            voiceQueuedDuringCheck = voiceQueuedDuringCheck || outputQueue.queued > 0
            return true
        }
    }

    @MainActor
    private func hardwareFormat() -> HardwareFormat {
        (AudioFormat(engine.inputNode.outputFormat(forBus: 0)), AudioFormat(engine.outputNode.outputFormat(forBus: 0)))
    }

    @MainActor
    private func verify(_ expected: HardwareRoute, format: HardwareFormat,
                        onFailure: @Sendable (Failure) -> Void) {
        defer {
            lock.withLock {
                routeChecks -= 1
                if routeChecks == 0 { voiceQueuedDuringCheck = false }
            }
        }
        guard lock.withLock({ running && !invalidated }) else { return }
        let current = Self.hardwareRoute()
        let sameFormat = expected == current && hardwareFormat() == format
        let queued = lock.withLock { voiceQueuedDuringCheck || outputQueue.queued > 0 }
        let reason: Failure?
        switch expected.action(on: current, engineRunning: engine.isRunning, sameInputFormat: sameFormat,
                               mayResume: !resumedCarAudio, voiceQueued: queued) {
        case .keep: return
        case .route: reason = .route
        case .format: reason = .format
        case .configuration: reason = .configuration
        case .resume: reason = resumeCarAudio(expected, format: format)
        }
        if let reason, invalidate() {
            player.stop()
            onFailure(reason)
        }
    }

    @MainActor
    private func playbackFailure() -> Failure? {
        let (active, checking) = lock.withLock { (running && !invalidated, routeChecks > 0) }
        guard active else { return invalidationFailure }
        if checking {
            guard expectedCarRoute == Self.hardwareRoute() else { return .route }
            if let hardwareCheck, hardwareCheck != hardwareFormat() { return .format }
        }
        return engine.isRunning ? nil : .configuration
    }

    @MainActor
    private func resumeCarAudio(_ expected: HardwareRoute, format: HardwareFormat) -> Failure? {
        let active = lock.withLock {
            guard running, !invalidated, outputQueue.queued == 0, !voiceQueuedDuringCheck else { return false }
            inputFrames.reset()
            generation += 1
            return true
        }
        guard active else { return .configuration }
        resumedCarAudio = true
        player.stop()
        guard Self.hardwareRoute() == expected else { return .route }
        guard hardwareFormat() == format else { return .format }
        guard lock.withLock({ running && !invalidated }) else { return nil }
        do { try engine.start() } catch { return .configuration }
        guard lock.withLock({ running && !invalidated }) else { return nil }
        guard Self.hardwareRoute() == expected else { return .route }
        guard hardwareFormat() == format else { return .format }
        guard engine.isRunning else { return .configuration }
        player.play()
        return nil
    }

    @MainActor
    private func canPlay() -> Bool {
        playbackFailure() == nil
    }

    /// Plays one frame of 16-bit 24 kHz mono after what is queued; `heard` gets its length in ms once it played.
    @MainActor
    func play(_ pcm: Data, audible: Bool, heard: @escaping @Sendable (Int) -> Void) -> Failure? {
        if schedule(pcm, audible: audible, heard: heard) { return nil }
        let reason = playbackFailure() ?? .playback
        guard invalidate() else { return invalidationFailure }
        player.stop()
        return reason
    }

    @MainActor
    private func schedule(_ pcm: Data, audible: Bool, heard: @escaping @Sendable (Int) -> Void) -> Bool {
        let frames = pcm.count / 2
        guard frames > 0, pcm.count.isMultiple(of: 2), canPlay(),
              let buffer = AVAudioPCMBuffer(pcmFormat: playback, frameCapacity: AVAudioFrameCount(frames)),
              let channel = buffer.floatChannelData?[0] else { return false }
        buffer.frameLength = AVAudioFrameCount(frames)
        pcm.withUnsafeBytes { raw in
            let samples = raw.bindMemory(to: Int16.self)
            for index in 0..<frames { channel[index] = Float(Int16(littleEndian: samples[index])) / 32768 }
        }
        let asked = lock.withLock { () -> Int? in
            guard running, !invalidated else { return nil }
            outputQueue.enqueue(audible: audible)
            if routeChecks > 0 { voiceQueuedDuringCheck = true }
            return generation
        }
        guard let asked else { return false }
        let ms = frames * 1000 / Int(Self.sampleRate)
        player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { @Sendable [weak self] _ in
            guard let self, self.lock.withLock({ self.played(asked, audible: audible) }) else { return }
            heard(ms)
        }
        if !player.isPlaying {
            guard canPlay() else { return false }
            player.play()
        }
        return true
    }

    /// Stops the Bot's voice at once and drops what was queued.
    @MainActor
    func interrupt() {
        let interrupted = lock.withLock {
            guard running, !invalidated else { return false }
            generation += 1
            if outputQueue.voices > 0 { voiceEnded = DispatchTime.now().uptimeNanoseconds }
            outputQueue = LiveCallOutputQueue()
            return true
        }
        guard interrupted else { return }
        player.stop()
        if canPlay() { player.play() }
    }

    /// Closes the microphone and speaker and gives the audio back to other apps.
    @MainActor
    func stop() {
        let wasRunning = lock.withLock { () -> Bool in
            let was = running
            validity.stop()
            inputFrames.reset()
            generation += 1
            outputQueue = LiveCallOutputQueue()
            voiceEnded = nil
            return was
        }
        removeObservers()
        if wasRunning {
            engine.inputNode.removeTap(onBus: 0)
            player.stop()
            engine.stop()
        }
        releaseSession()
    }

    @MainActor
    private func releaseSession() {
        guard sessionActive else { return }
        sessionActive = false
        expectedCarRoute = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    @MainActor
    private func removeObservers() {
        let center = NotificationCenter.default
        if let interruptionObserver { center.removeObserver(interruptionObserver) }
        interruptionObserver = nil
        for observer in observers { center.removeObserver(observer) }
        observers = []
    }

    /// One frame of the Bot's voice was heard; false for one an interruption dropped. Called under the lock.
    private func played(_ asked: Int, audible: Bool) -> Bool {
        guard generation == asked else { return false }
        if outputQueue.complete(audible: audible) { voiceEnded = DispatchTime.now().uptimeNanoseconds }
        return true
    }

    private func collect(_ pcm: Data) -> ([Data], Bool) {
        lock.withLock {
            if running, !invalidated { inputStartup.observedPCM() }
            guard running, !invalidated, !muted else { inputFrames.reset(); return ([], false) }
            guard routeChecks == 0 else { return ([], false) }
            let sinceVoice = voiceEnded.map { Int((DispatchTime.now().uptimeNanoseconds &- $0) / 1_000_000) }
            let suppressed = !profile.listens(speaking: outputQueue.voices > 0, msSinceVoice: sinceVoice)
            return (inputFrames.append(pcm, suppressingEcho: suppressed), suppressed)
        }
    }

    private func observeInput() -> Bool {
        lock.withLock {
            guard running, !invalidated, routeChecks == 0 else { return false }
            inputStartup.observedBuffer()
            return true
        }
    }

    func inputStartupFailure() -> LiveCallInputStartup.Problem? {
        lock.withLock {
            guard running, !invalidated else { return nil }
            return inputStartup.problem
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
