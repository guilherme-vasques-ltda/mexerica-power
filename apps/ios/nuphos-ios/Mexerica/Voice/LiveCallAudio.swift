import AVFoundation

/// The call's microphone and speaker, with the system's echo cancellation on the iPhone and the car's audio
/// in CarPlay (`LiveCallAudioProfile`). The microphone goes out as 16-bit 24 kHz mono in frames of 40 ms; the
/// Bot's voice plays in order and each frame says when it was heard. Nothing is written to disk or logged.
nonisolated final class LiveCallAudio: @unchecked Sendable {
    static let sampleRate = 24_000.0
    enum Failure: Error {
        case interruption, configuration, format, route, routeUnavailable, playback
        case inputSetup(LiveCallInputSetup, recovering: Bool), input(LiveCallInputStartup.Problem)
    }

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
    private struct Capture: Sendable {
        let attempt: LiveCallAttempt?
        let frame: @Sendable (Data, Bool) -> Void
        let failure: @Sendable (Failure) -> Void
    }
    private struct PreparedInput {
        let format: AVAudioFormat
        let converter: AVAudioConverter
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
    private var acceptsCapture: Bool { running && !invalidated && routeChecks == 0 && !phoneRecoveryPending }
    private var routeChecks = 0
    private var phoneRecoveryPending = false
    private var phoneRecoveryTask: Task<Failure?, Never>?
    private var inputCheck: Task<Void, Never>?
    private var capture: Capture?
    private var inputTapInstalled = false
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
    private func usesCarOutput() -> Bool {
        fromCar || Self.hardwareRoute().outputs.contains(.carAudio)
    }

    @MainActor
    func prepare(onInterruption: @escaping @Sendable () -> Void) async throws {
        try checkCarAudio()
        let session = AVAudioSession.sharedInstance()
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification, object: nil, queue: nil
        ) { [weak self] note in
            let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard type == AVAudioSession.InterruptionType.began.rawValue, let self else { return }
            if self.invalidate(interruption: true) { onInterruption() }
        }
        let carBeforeActivation = usesCarOutput()
        if carBeforeActivation {
            try session.setCategory(.playAndRecord, mode: .default, options: [])
        } else {
            var options: AVAudioSession.CategoryOptions = [.defaultToSpeaker]
            if #available(iOS 26, *) { options.insert(.allowBluetoothHFP) }
            try session.setCategory(.playAndRecord, mode: .voiceChat, options: options)
        }
        try checkCarAudio()
        try session.setActive(true)
        sessionActive = true
        try checkCarAudio()
        guard carBeforeActivation || usesCarOutput() else { return }
        if !carBeforeActivation {
            try session.setCategory(.playAndRecord, mode: .default, options: [])
            try checkCarAudio()
        }
        var preferred = session.availableInputs?.first { $0.portType == .carAudio }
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

    /// The car may have moved the sound between `prepare` and `start`: the route is waited for again only then.
    @MainActor
    func recheckCarRoute() async throws {
        try checkCarAudio()
        guard let expectedCarRoute, expectedCarRoute != Self.hardwareRoute() else { return }
        let needsCarInput = AVAudioSession.sharedInstance().availableInputs?.contains { $0.portType == .carAudio } == true
        self.expectedCarRoute = try await waitForCarRoute(until: .now + .seconds(4)) {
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
            case .wait: try await Task.sleep(until: min(deadline, .now + LiveCallAudioSettle.interval), clock: .continuous)
            }
        }
    }

    /// Opens the microphone and speaker. `onFrame` runs on the audio thread; `onFailure` when the audio stops by
    /// itself mid-call. A start that fails part way undoes what it set up and throws, so the call can say why.
    @MainActor
    func start(attempt: LiveCallAttempt?, onFrame: @escaping @Sendable (Data, Bool) -> Void,
               onFailure: @escaping @Sendable (Failure) -> Void) async throws {
        let capture = Capture(attempt: attempt, frame: onFrame, failure: onFailure)
        do {
            let routeIsCar = expectedCarRoute != nil
            let profile = LiveCallAudioProfile.pick(fromCar: fromCar, routeIsCar: routeIsCar)
            lock.withLock { self.profile = profile }
            let route = expectedCarRoute
            guard profile != .car || route != nil else { throw Failure.route }
            let (inputRoute, input) = try await waitForInput(expectedCar: route, profile: profile)
            guard try startupRoute(expectedCar: route) == inputRoute else { throw Failure.route }
            try checkInputFormat(input)
            installInput(capture, using: input)
            engine.prepare()
            guard try startupRoute(expectedCar: route) == inputRoute else { throw Failure.route }
            try checkInputFormat(input)
            try engine.start()
            guard try startupRoute(expectedCar: route) == inputRoute else { throw Failure.route }
            guard engine.isRunning else { throw Failure.configuration }
            try checkInputFormat(input)
            player.play()
            guard lock.withLock({ validity.start() }) else { throw invalidationFailure }
            recordRoute(for: attempt)
            self.capture = capture
            watchInput(capture)
            let formatSignature = route.map { _ in
                (input: AudioFormat(input.format), output: AudioFormat(engine.outputNode.outputFormat(forBus: 0)))
            }
            hardwareCheck = formatSignature
            let verifyRoute: @Sendable () -> Void = { [weak self] in
                guard let self, let route, let formatSignature, self.requestRouteCheck() else { return }
                Task { @MainActor in
                    self.recordRoute(for: attempt)
                    self.verify(route, format: formatSignature, onFailure: onFailure)
                }
            }
            let center = NotificationCenter.default
            observers = [
                center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
                    guard let self else { return }
                    if profile == .car {
                        verifyRoute()
                    } else if self.beginPhoneRecovery() {
                        Task { @MainActor in
                            if let failure = await self.recoverPhone() { onFailure(failure) }
                        }
                    }
                },
            ]
            if profile == .car {
                observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { _ in
                    verifyRoute()
                })
                verifyRoute()
            } else {
                observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { [weak self] _ in
                    Task { @MainActor in
                        guard let self, self.lock.withLock({ self.running && !self.invalidated }) else { return }
                        self.recordRoute(for: attempt)
                        if let failure = await self.preparePhonePlayback() { onFailure(self.rejectPlayback(failure)) }
                    }
                })
            }
        } catch {
            recordRoute(for: attempt)
            removeObservers()
            removeInput()
            player.stop()
            engine.stop()
            lock.withLock { validity.stop() }
            releaseSession()
            throw error
        }
    }

    @MainActor
    private func startupRoute(expectedCar: HardwareRoute?) throws -> HardwareRoute {
        try checkCarAudio()
        let current = Self.hardwareRoute()
        if let expectedCar {
            guard current == expectedCar else { throw Failure.route }
        } else if current.outputs.contains(.carAudio) {
            throw Failure.route
        }
        return current
    }

    @MainActor
    private func waitForInput(expectedCar: HardwareRoute?, profile: LiveCallAudioProfile) async throws -> (HardwareRoute, PreparedInput) {
        var configured = false
        return try await LiveCallAudioSettle.wait(check: checkCarAudio, probe: { () throws -> Result<(HardwareRoute, PreparedInput), Failure> in
            let route = try startupRoute(expectedCar: expectedCar)
            if !configured {
                if let problem = inputHardwareProblem() { return .failure(.inputSetup(problem, recovering: false)) }
                guard !route.inputs.isEmpty, !route.outputs.isEmpty else { return .failure(.routeUnavailable) }
                let input = engine.inputNode
                if profile.voiceProcessing { try input.setVoiceProcessingEnabled(true) }
                if player.engine == nil { engine.attach(player) }
                engine.connect(player, to: engine.mainMixerNode, format: playback)
                configured = true
            }
            switch readInput(recovering: false) {
            case .failure(let reason): return .failure(reason)
            case .success(let input):
                guard !route.inputs.isEmpty, !route.outputs.isEmpty else { return .failure(.routeUnavailable) }
                guard try startupRoute(expectedCar: expectedCar) == route else { return .failure(.route) }
                return .success((route, input))
            }
        })
    }

    @MainActor
    private func inputHardwareProblem() -> LiveCallInputSetup? {
        let format = engine.inputNode.inputFormat(forBus: 0)
        return LiveCallInputSetup.invalidFormat(rate: format.sampleRate, channels: format.channelCount)
    }

    @MainActor
    private func checkInputFormat(_ input: PreparedInput) throws {
        if let problem = inputHardwareProblem() { throw Failure.inputSetup(problem, recovering: false) }
        let tap = engine.inputNode.outputFormat(forBus: 0)
        if let problem = LiveCallInputSetup.invalidFormat(rate: tap.sampleRate, channels: tap.channelCount) {
            throw Failure.inputSetup(problem, recovering: false)
        }
        guard AudioFormat(tap) == AudioFormat(input.format) else { throw Failure.format }
    }

    @MainActor
    private func readInput(recovering: Bool) -> Result<PreparedInput, Failure> {
        if let problem = inputHardwareProblem() { return .failure(.inputSetup(problem, recovering: recovering)) }
        let format = engine.inputNode.outputFormat(forBus: 0)
        return LiveCallInputSetup.makeConverter(rate: format.sampleRate, channels: format.channelCount) {
            AVAudioConverter(from: format, to: wire)
        }
        .map { PreparedInput(format: format, converter: $0) }
        .mapError { .inputSetup($0, recovering: recovering) }
    }

    @MainActor
    private func installInput(_ capture: Capture, using input: PreparedInput) {
        let converter = input.converter
        let wire = wire
        engine.inputNode.installTap(onBus: 0, bufferSize: 2048, format: input.format) { @Sendable [weak self] buffer, _ in
            guard let self, let epoch = self.observeInput(),
                  let pcm = Self.convert(buffer, with: converter, to: wire) else { return }
            let (frames, suppressed) = self.collect(pcm, epoch: epoch, attempt: capture.attempt)
            for frame in frames {
                guard self.lock.withLock({ self.acceptsCapture && self.generation == epoch && !self.muted }) else { break }
                capture.frame(frame, suppressed)
            }
        }
        inputTapInstalled = true
    }

    @MainActor
    private func removeInput() {
        guard inputTapInstalled else { return }
        engine.inputNode.removeTap(onBus: 0)
        inputTapInstalled = false
    }

    @MainActor
    private func watchInput(_ capture: Capture) {
        inputCheck?.cancel()
        inputCheck = Task { [weak self] in
            try? await Task.sleep(for: .seconds(4))
            guard !Task.isCancelled, let problem = self?.inputStartupFailure() else { return }
            capture.failure(.input(problem))
        }
    }

    @MainActor
    func recordRoute(for attempt: LiveCallAttempt?) {
        guard sessionActive, let attempt else { return }
        let route = Self.hardwareRoute()
        attempt.route(.init(inputs: route.inputs.map(Self.port), outputs: route.outputs.map(Self.port)))
    }

    private static func hardwareRoute() -> HardwareRoute {
        let route = AVAudioSession.sharedInstance().currentRoute
        return HardwareRoute(inputs: route.inputs.map(\.portType), outputs: route.outputs.map(\.portType))
    }

    private static func port(_ type: AVAudioSession.Port) -> LiveCallAttempt.Port {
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

    private func beginPhoneRecovery() -> Bool {
        lock.withLock {
            guard running, !invalidated, !phoneRecoveryPending else { return false }
            phoneRecoveryPending = true
            generation += 1
            inputFrames.reset()
            inputStartup = LiveCallInputStartup()
            return true
        }
    }

    @MainActor
    private func phoneAction(_ route: HardwareRoute) -> LiveCallPhoneRecovery.Action {
        let engineRunning = engine.isRunning
        return lock.withLock {
            LiveCallPhoneRecovery.action(
                active: running && !invalidated, carRoute: route.outputs.contains(.carAudio),
                routeReady: !route.inputs.isEmpty && !route.outputs.isEmpty, engineRunning: engineRunning,
                pending: phoneRecoveryPending, queued: outputQueue.queued > 0
            )
        }
    }

    @MainActor
    private func preparePhonePlayback() async -> Failure? {
        switch phoneAction(Self.hardwareRoute()) {
        case .keep: return nil
        case .inactive: return invalidationFailure
        case .carRoute: return .route
        case .lostPlayback: return .playback
        case .wait, .resume:
            _ = beginPhoneRecovery()
            return await recoverPhone()
        }
    }

    @MainActor
    private func recoverPhone() async -> Failure? {
        if let phoneRecoveryTask { return await phoneRecoveryTask.value }
        let task = Task<Failure?, Never> {
            defer { phoneRecoveryTask = nil }
            if let failure = await restartPhone() { return rejectPlayback(failure) }
            return nil
        }
        phoneRecoveryTask = task
        return await task.value
    }

    @MainActor
    private func restartPhone() async -> Failure? {
        guard let capture else { return .configuration }
        let deadline = ContinuousClock.now + LiveCallAudioSettle.window
        var failure = Failure.configuration
        while !Task.isCancelled {
            let route = Self.hardwareRoute()
            switch phoneAction(route) {
            case .keep: return nil
            case .inactive: return invalidationFailure
            case .carRoute: return .route
            case .lostPlayback: return .playback
            case .wait: failure = .routeUnavailable
            case .resume:
                do {
                    if try restartPhone(on: route, capture: capture) { return nil }
                    failure = .configuration
                } catch {
                    failure = error as? Failure ?? .configuration
                }
            }
            guard ContinuousClock.now < deadline else { return failure }
            try? await Task.sleep(until: min(deadline, .now + LiveCallAudioSettle.interval), clock: .continuous)
        }
        return invalidationFailure
    }

    @MainActor
    private func restartPhone(on route: HardwareRoute, capture: Capture) throws -> Bool {
        try checkCarAudio()
        player.stop()
        engine.stop()
        removeInput()
        try checkCarAudio()
        guard Self.hardwareRoute() == route else { return false }
        let input = try readInput(recovering: true).get()
        installInput(capture, using: input)
        engine.prepare()
        try checkCarAudio()
        guard Self.hardwareRoute() == route else { return false }
        try engine.start()
        try checkCarAudio()
        guard Self.hardwareRoute() == route,
              AudioFormat(engine.inputNode.outputFormat(forBus: 0)) == AudioFormat(input.format),
              engine.isRunning else { return false }
        player.play()
        guard lock.withLock({ () -> Bool in
            guard running, !invalidated else { return false }
            phoneRecoveryPending = false
            return true
        }) else { throw invalidationFailure }
        recordRoute(for: capture.attempt)
        watchInput(capture)
        return true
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
        let (active, checking, recovering) = lock.withLock { (running && !invalidated, routeChecks > 0, phoneRecoveryPending) }
        guard active else { return invalidationFailure }
        if recovering || profile == .phone && usesCarOutput() { return .route }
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
    func play(_ pcm: Data, audible: Bool, heard: @escaping @MainActor @Sendable (Int) -> Void) async -> Failure? {
        guard !pcm.isEmpty, pcm.count.isMultiple(of: 2) else { return rejectPlayback(.playback) }
        if profile == .phone, let failure = await preparePhonePlayback() { return rejectPlayback(failure) }
        if schedule(pcm, audible: audible, heard: heard) { return nil }
        if profile == .phone, playbackFailure() != nil {
            if let failure = await preparePhonePlayback() { return rejectPlayback(failure) }
            if schedule(pcm, audible: audible, heard: heard) { return nil }
        }
        return rejectPlayback(playbackFailure() ?? .playback)
    }

    @MainActor
    private func rejectPlayback(_ reason: Failure) -> Failure {
        if invalidate() { player.stop() }
        return lock.withLock { interrupted ? .interruption : reason }
    }

    @MainActor
    private func schedule(_ pcm: Data, audible: Bool, heard: @escaping @MainActor @Sendable (Int) -> Void) -> Bool {
        let frames = pcm.count / 2
        guard frames > 0, pcm.count.isMultiple(of: 2), canPlay(),
              let buffer = AVAudioPCMBuffer(pcmFormat: playback, frameCapacity: AVAudioFrameCount(frames)),
              let channel = buffer.floatChannelData?[0] else { return false }
        buffer.frameLength = AVAudioFrameCount(frames)
        pcm.withUnsafeBytes { raw in
            let samples = raw.bindMemory(to: Int16.self)
            for index in 0..<frames { channel[index] = Float(Int16(littleEndian: samples[index])) / 32768 }
        }
        guard canPlay() else { return false }
        let asked = lock.withLock { () -> Int? in
            guard running, !invalidated, !phoneRecoveryPending else { return nil }
            outputQueue.enqueue(audible: audible)
            if routeChecks > 0 { voiceQueuedDuringCheck = true }
            return generation
        }
        guard let asked else { return false }
        let ms = frames * 1000 / Int(Self.sampleRate)
        player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { @Sendable [weak self] _ in
            Task { @MainActor in
                guard let self, self.engine.isRunning,
                      self.lock.withLock({ self.played(asked, audible: audible) }) else { return }
                heard(ms)
            }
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
        phoneRecoveryTask?.cancel()
        inputCheck?.cancel()
        inputCheck = nil
        capture = nil
        removeObservers()
        if wasRunning {
            removeInput()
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

    private func collect(_ pcm: Data, epoch: Int, attempt: LiveCallAttempt?) -> ([Data], Bool) {
        lock.withLock {
            guard acceptsCapture, generation == epoch else { return ([], false) }
            inputStartup.observedPCM()
            guard !muted else { inputFrames.reset(); return ([], false) }
            if let attempt, attempt.needsCaptureSignal, pcm.contains(where: { $0 != 0 }) {
                attempt.observedCaptureSignal()
            }
            let sinceVoice = voiceEnded.map { Int((DispatchTime.now().uptimeNanoseconds &- $0) / 1_000_000) }
            let suppressed = !profile.listens(speaking: outputQueue.voices > 0, msSinceVoice: sinceVoice)
            return (inputFrames.append(pcm, suppressingEcho: suppressed), suppressed)
        }
    }

    private func observeInput() -> Int? {
        lock.withLock {
            guard acceptsCapture else { return nil }
            inputStartup.observedBuffer()
            return generation
        }
    }

    func inputStartupFailure() -> LiveCallInputStartup.Problem? {
        lock.withLock {
            guard running, !invalidated, !phoneRecoveryPending else { return nil }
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
