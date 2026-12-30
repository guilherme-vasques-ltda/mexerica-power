import AVFoundation
import Foundation
import Network
import Observation

/// What a call with the person's own Bot sends from its live area: the model and voice it saved, if any.
struct BotLiveCall: Equatable {
    let model: String?
    let voice: String?
}

/// One live call with the Bot of an open chat, carried by our server's relay (MEP-198). The app only talks to
/// our server: the provider, its key and the call's instructions stay there. Live captions live only in the call and are never logged.
@MainActor @Observable
final class LiveCall: Identifiable {
    enum Shown: Equatable {
        case connecting, listening, speaking, botWorking, approvalWaiting, ended
    }

    let id = UUID()
    /// Nil while captions are unavailable. A supported call owns its lines until it closes.
    private(set) var transcript: LiveCallTranscript?
    let chat: ChatSession
    private(set) var destination: String?
    let provider: String
    private(set) var state = LiveCallState()
    private(set) var muted = false
    private(set) var inputLevels: [CGFloat] = []
    private let inputMeter = SpeechInputMeter()
    /// Google's terms must be accepted before this Gemini call can open; the screen asks.
    private(set) var needsTerms = false
    /// The person has yet to say whether this Gemini call may reach their Bot; the screen asks once.
    private(set) var asksBot = false

    /// The voice for the next call, and what of this one is kept.
    let voices: LiveCallVoices

    private let token: String
    private let userID: String?
    private let silenceSeconds: Int?
    /// Whether the choice to let the Bot join is read before the call opens, until it is read or answered.
    private var readsBot: Bool
    /// The person's own Bot calls with its saved live voice and silence; a refusal ends the call, never retried with other picks.
    private let botSettings: BotLiveCall?
    private let audio: LiveCallAudio
    private let fromCar: Bool
    private var carPlayAttempt: CarPlayAttempt?
    /// Opened to read what already waited; each card and what became of it goes to `onCard`.
    private let readsWaiting: Bool
    private var takesAnswers = false
    /// The server reads what waits in another conversation while this call goes on.
    private(set) var opensOthers = false
    var onCard: ((LiveCallServerMessage) -> Void)?
    /// The place this iPhone found for each one the server asked about.
    private var calledPlaces: [String: String] = [:]
    private var pathMonitor: NWPathMonitor?
    private var socket: URLSessionWebSocketTask?
    private var urlSession: URLSession?
    private var tasks: [Task<Void, Never>] = []
    /// In the car, the sound made ready while the server opens its side.
    private var audioReady: Task<Void, Error>?
    private var owedScheduled = false
    private var readyReceived = false
    private static let places = LiveCallPlaces()
    private var openingAudio: LiveCallOpeningBuffer?
    private let clock = ContinuousClock.now

    init(chat: ChatSession, token: String, provider: String, userID: String?, silenceSeconds: Int?, readsBot: Bool = false,
         carPlayAttempt: CarPlayAttempt? = nil, botSettings: BotLiveCall? = nil, readsWaiting: Bool = false) {
        self.readsWaiting = readsWaiting
        self.carPlayAttempt = carPlayAttempt
        fromCar = carPlayAttempt != nil
        audio = LiveCallAudio(fromCar: carPlayAttempt != nil)
        self.botSettings = carPlayAttempt == nil ? botSettings : nil
        self.readsBot = readsBot
        self.chat = chat
        self.token = token
        self.provider = provider
        self.userID = userID
        self.silenceSeconds = silenceSeconds
        voices = LiveCallVoices(botId: carPlayAttempt == nil && botSettings != nil ? chat.sessionId : nil, teamId: chat.teamId,
                                token: token, provider: provider, userID: userID)
    }

    var shown: Shown {
        switch state.phase {
        case .connecting: return .connecting
        case .ended: return .ended
        case .live:
            if state.playback.speaking { return .speaking }
            if cardWaiting { return .approvalWaiting }
            if chat.isStreaming || chat.submitting { return .botWorking }
            return .listening
        }
    }

    var failure: String? { if case .ended(let why) = state.phase { why } else { nil } }
    /// The code the call ended with, for a screen that words it itself: a refusal of the server, the reason it
    /// sent, or what failed on this side. nil while the call goes on and when the person hung up.
    private(set) var endCode: String?
    private(set) var endStatus: Int?
    /// A card the server announced may be allowed by saying so; the chat still shows it.
    var allowByVoice: Bool { shown == .approvalWaiting && state.cardByVoice }

    /// The card itself is shown by the chat, never sent by the call.
    private var cardWaiting: Bool {
        chat.messages.contains { message in
            message.role == .assistant && message.parts.contains { part in
                if case .tool(let tool) = part { tool.state == .approvalRequested } else { false }
            }
        }
    }

    func toggleMute() {
        muted.toggle()
        audio.setMuted(muted)
        _ = inputMeter.take()
        inputLevels.removeAll()
        if state.phase == .live { send(LiveCallAppMessage.mute(muted)) }
    }

    /// The microphone waits while the car shows no voice screen, and opens again with it.
    func hold(_ on: Bool) { if muted != on { toggleMute() } }

    /// Has the call read what waits in another conversation, or go back to its own with nil.
    func readWaiting(in session: String?) {
        guard opensOthers, state.phase == .live else { return }
        send(LiveCallAppMessage.waiting(session: session))
    }

    /// A button's yes or no to the card being read; the server takes a yes only once it was read whole.
    func answer(card: String, allow: Bool) {
        guard takesAnswers, state.phase == .live else { return }
        send(LiveCallAppMessage.answer(card: card, allow: allow))
    }

    func setPace(_ value: String) { apply(state.askPace(value)) }

    // MARK: Opening and closing

    func start() {
        guard tasks.isEmpty, !state.ended else { return }
        #if DEBUG
        // `-preview-live-call`: the strip of a call under way, without the microphone or a server.
        if CommandLine.arguments.contains("-preview-live-call") {
            guard state.phase == .connecting else { return }
            var words = LiveCallTranscript()
            if CommandLine.arguments.contains("-preview-live-words") {
                words.update(.user, text: "Como estão os pedidos?", complete: true)
                words.update(.assistant, text: "Falta conferir um pedido da loja.", complete: true)
            }
            transcript = words
            state.audioStarted(maxCallSeconds: 600)
            return
        }
        #endif
        tasks.append(Task { await open() })
    }

    /// Records the person's yes to Google's terms, then opens the call again.
    func acceptTerms() {
        needsTerms = false
        tasks = [Task {
            do {
                try await LiveCallAPI.acceptKnownGeminiTerms(token: token)
                await open()
            } catch {
                if LiveCallModel.asksForGeminiTerms(error) { needsTerms = true } else { fail(error) }
            }
        }]
    }

    /// Keeps the person's yes or no, then opens the call. A yes that could not be kept ends the call with the
    /// reason; a no that could not be kept still calls, and the call only talks.
    func answerBot(_ allowed: Bool) {
        asksBot = false
        tasks = [Task {
            do {
                _ = try await LiveCallAPI.chooseGeminiBot(allowed: allowed, token: token)
            } catch {
                if allowed {
                    carPlayAttempt?.finish(.failed(.refused), at: .preflight)
                    return apply(state.fail(String(localized: "Could not save your choice")))
                }
            }
            await open()
        }]
    }

    func hangUp() {
        carPlayAttempt?.finish(.local, at: .local)
        apply(state.hangUp())
    }

    private func open() async {
        guard !state.ended, !Task.isCancelled else { return }
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
        if carPlayAttempt == nil { carPlayAttempt = LiveCallDiagnostics.begin(for: token, origin: .phone) }
        #endif
        carPlayAttempt?.advance(.permission)
        let permission: Bool
        if fromCar {
            permission = AVAudioApplication.shared.recordPermission == .granted
        } else {
            permission = await AVAudioApplication.requestRecordPermission()
        }
        guard !state.ended, !Task.isCancelled else { return }
        guard permission else {
            let denied = AVAudioApplication.shared.recordPermission == .denied
            carPlayAttempt?.finish(.failed(denied ? .permissionDenied : .permissionNotGranted), at: .permission)
            endCode = "microphone"
            return apply(state.fail(String(localized: "Allow the microphone for Mexerica in the Settings app to call.")))
        }
        let saved = LiveCallChoice(userID: userID, provider: provider)
        do {
            // Google's terms are checked here too, not only by the server's 409: no Gemini call opens without them.
            if LiveCallModel.needsGeminiTerms(provider: provider), try await !LiveCallAPI.geminiTerms(token: token).accepted {
                needsTerms = true
                return
            }
            // After the terms, once: a choice that cannot be read never holds the call back and never counts as a yes.
            if readsBot {
                let choice = try? await LiveCallAPI.geminiBot(token: token)
                guard !state.ended, !Task.isCancelled else { return }
                readsBot = false
                if LiveCallModel.asksGeminiBot(choice) {
                    asksBot = true
                    return
                }
            }
        } catch {
            if LiveCallModel.asksForGeminiTerms(error) { needsTerms = true } else { fail(error, at: .preflight) }
            return
        }
        guard !state.ended, !Task.isCancelled else { return }
        carPlayAttempt?.advance(.post)
        if let attempt = carPlayAttempt { readPath(for: attempt) }
        let claimed: String?
        do {
            claimed = try await Self.places.claim(abandoned: { self.state.ended },
                                                  ask: {
                                                      self.readyCarAudio()
                                                      return try await self.askForPlace(saved)
                                                  },
                                                  giveBack: { await self.giveBack($0) })
        } catch {
            guard !state.ended else { return }
            if LiveCallModel.asksForGeminiTerms(error) { needsTerms = true } else { fail(error, at: .post) }
            return
        }
        guard let callId = claimed else { return }
        guard !state.ended, !Task.isCancelled else {
            Self.places.release(callId) { await self.giveBack($0) }
            return
        }
        // A server that would only talk, and never read what waits, is hung up on before it starts.
        guard !readsWaiting || takesAnswers else {
            Self.places.release(callId) { await self.giveBack($0) }
            carPlayAttempt?.finish(.failed(.unavailable), at: .post)
            endCode = "voice_cards_unavailable"
            return apply(state.fail(LiveCallWords.ended("unreachable")))
        }
        carPlayAttempt?.advance(.socket)
        do {
            let onOpen: (@Sendable () -> Void)?
            if let attempt = carPlayAttempt {
                onOpen = { attempt.advance(.ready) }
            } else {
                onOpen = nil
            }
            let (session, socket) = try LiveCallAPI.socket(callId: callId, teamId: chat.teamId, token: token, onOpen: onOpen)
            urlSession = session
            self.socket = socket
            socket.resume()
            tasks.append(Task { await receive(socket) })
            tasks.append(Task {
                try? await Task.sleep(for: .seconds(LiveCallState.readySeconds))
                if !Task.isCancelled, !readyReceived, state.phase == .connecting {
                    carPlayAttempt?.finish(.failed(.timeout))
                    endCode = "unreachable"
                    apply(state.fail(LiveCallWords.ended("unreachable")))
                }
            })
        } catch {
            fail(error, at: .socket)
        }
    }

    private func readPath(for attempt: LiveCallAttempt) {
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak monitor] path in
            let paths: [(NWInterface.InterfaceType, LiveCallAttempt.Path)] = [(.wifi, .wifi), (.cellular, .cellular), (.wiredEthernet, .wired)]
            let used = paths.filter { path.usesInterfaceType($0.0) }
            attempt.path(path.status != .satisfied ? .unavailable : used.count > 1 ? .multiple : used.first?.1 ?? .other)
            monitor?.cancel()
        }
        pathMonitor = monitor
        monitor.start(queue: .global(qos: .utility))
    }

    /// Nil when the person hung up before a second request, without the saved picks, was made.
    private func askForPlace(_ saved: LiveCallChoice) async throws -> String? {
        if let botSettings {
            return try await openCall(model: botSettings.model ?? saved.model, voice: botSettings.voice ?? saved.voice)
        }
        do {
            return try await openCall(model: saved.model, voice: saved.voice)
        } catch let refusal as LiveCallRefusal where ["voice_model_unavailable", "voice_voice_unavailable"].contains(refusal.code) {
            guard !state.ended else { return nil }
            return try await openCall(model: nil, voice: nil)
        }
    }

    /// Connecting to an unused place and hanging up at once is what releases it, on any server.
    private func giveBack(_ callId: String) async {
        guard let opened = try? LiveCallAPI.socket(callId: callId, teamId: chat.teamId, token: token) else { return }
        let (session, unused) = opened
        unused.resume()
        let limit = Task {
            try? await Task.sleep(for: .seconds(5))
            if !Task.isCancelled { unused.cancel(with: .normalClosure, reason: nil) }
        }
        try? await unused.send(.string(LiveCallAppMessage.hangup))
        while (try? await unused.receive()) != nil {}
        limit.cancel()
        session.finishTasksAndInvalidate()
    }

    /// What opening this call asks of the server.
    func callBody(model: String?, voice: String?) -> [String: Any] {
        LiveCallModel.callBody(sessionId: chat.sessionId, provider: provider, model: model, voice: voice,
                               language: LiveCallAPI.language, silenceSeconds: silenceSeconds,
                               useBotSettings: botSettings != nil, cards: readsWaiting, places: preparesPlaces, car: fromCar,
                               opens: fromCar && !readsWaiting, transcripts: !fromCar && !readsWaiting)
    }

    private func openCall(model: String?, voice: String?) async throws -> String {
        let opened = try await LiveCallAPI.openCall(teamId: chat.teamId, body: callBody(model: model, voice: voice), token: token)
        if opened.transcripts, !fromCar, !readsWaiting, !state.ended {
            transcript = LiveCallTranscript()
        }
        opensOthers = opened.opens
        takesAnswers = opened.opens || (readsWaiting && opened.cards)
        return opened.id
    }

    // MARK: Automations by place

    /// Only where the server announces it, and not in a call opened just to read what waits.
    private var preparesPlaces: Bool {
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
        !readsWaiting && VoiceOffer.shared.capabilities(for: token, consent: true)?.relay?.places == 1
        #else
        false
        #endif
    }

    private func place(_ message: LiveCallServerMessage) {
        #if os(iOS) && !NUPHOS_SHARE_EXTENSION
        guard preparesPlaces, state.phase == .live else { return }
        switch message {
        case .place(let id, let name):
            let called = PlaceMonitor.shared.called(name)
            calledPlaces[id] = called.placeId
            send(LiveCallAppMessage.place(id: id, state: called.state))
        case .placeCreate(let id, let leaving, let task):
            // Only the place this iPhone answered for, and once.
            guard let placeId = calledPlaces.removeValue(forKey: id) else { return send(LiveCallAppMessage.placeCreated(id: id, ok: false)) }
            var draft = AutomationDraft()
            draft.start = leaving ? .leave : .arrive
            draft.placeId = placeId
            draft.botId = chat.sessionId
            draft.task = task
            Task {
                let made = try? await AutomationsAPI.create(draft, key: "ios:\(self.id.uuidString):\(id)", token: token, teamId: chat.teamId)
                let kept = made.map {
                    PlaceMonitor.shared.use(PlaceAutomation(id: $0, teamId: chat.teamId, placeId: placeId, event: leaving ? .leave : .arrive))
                }
                guard state.phase == .live else { return }
                send(LiveCallAppMessage.placeCreated(id: id, ok: kept == true))
            }
        default: break
        }
        #endif
    }

    private func fail(_ error: Error, at stage: LiveCallAttempt.Stage = .preflight) {
        guard !state.ended, !Task.isCancelled else { return }
        let refusal = error as? LiveCallRefusal
        endCode = refusal == nil ? "unreachable" : refusal?.code ?? "refused"
        if refusal?.status == 401 {
            endStatus = 401
        } else if case NuphosAPI.Failure.unauthorized = error {
            endStatus = 401
        } else if case NuphosAPI.Failure.invalidResponse = error {
            endCode = "protocol"
        }
        let reason: LiveCallAttempt.Failure
        if endStatus == 401 { reason = .signedOut }
        else {
            switch endCode {
            case "protocol", "voice_relay_upgrade", "upgrade_required": reason = .protocolMismatch
            case "voice_provider_unreachable", "voice_provider_refused", "voice_provider_limited": reason = .provider
            case "unreachable": reason = .transport
            default: reason = .refused
            }
        }
        carPlayAttempt?.finish(.failed(reason), at: stage)
        let words = endStatus == 401 ? NuphosAPI.Failure.unauthorized.errorDescription :
            refusal?.errorDescription ?? LiveCallWords.ended(endCode)
        apply(state.fail(words))
    }

    // MARK: The server's messages

    private func receive(_ socket: URLSessionWebSocketTask) async {
        var receivedMessage = false
        while !Task.isCancelled {
            let message: URLSessionWebSocketTask.Message
            do { message = try await socket.receive() } catch {
                if !Task.isCancelled, !state.ended {
                    endCode = "dropped"
                    let status = (socket.response as? HTTPURLResponse)?.statusCode
                    let urlError = error as? URLError
                    let reason: LiveCallAttempt.Failure
                    if status == 401 || urlError?.code == .userAuthenticationRequired {
                        endStatus = 401
                        reason = .signedOut
                    } else if let status, status != 101 {
                        endCode = "refused"
                        reason = .refused
                    } else if urlError?.code == .badServerResponse {
                        endCode = "protocol"
                        reason = .protocolMismatch
                    } else {
                        reason = .transport
                    }
                    carPlayAttempt?.finish(.failed(reason), at: .socket)
                    apply(state.dropped(endStatus == 401 ? NuphosAPI.Failure.unauthorized.errorDescription : nil))
                }
                return
            }
            if !receivedMessage {
                receivedMessage = true
                carPlayAttempt?.advance(.ready)
            }
            let packet: LiveCallOpeningBuffer.Packet
            switch message {
            case .string(let text):
                guard text.utf8.count <= LiveCallServerMessage.maximumTextBytes else {
                    endCode = "protocol"
                    carPlayAttempt?.finish(.failed(.protocolMismatch), at: .socket)
                    apply(state.dropped())
                    return
                }
                // A message this app does not know is ignored: a newer server may say more.
                guard let parsed = LiveCallServerMessage.parse(text) else { continue }
                if case .ready(let maxCallSeconds, _, let pace, let destination) = parsed {
                    guard !readyReceived, !state.ended else { continue }
                    readyReceived = true
                    self.destination = destination
                    openingAudio = LiveCallOpeningBuffer()
                    tasks.append(Task { await finishOpening(maxCallSeconds: maxCallSeconds, pace: pace) })
                    continue
                }
                packet = .control(parsed)
            case .data(let pcm):
                packet = .audio(pcm)
            @unknown default:
                continue
            }
            if openingAudio != nil, !packet.bypassesOpening {
                guard openingAudio?.append(packet) == true else {
                    audioFailed(.playback, rejectedPlayback: true)
                    return
                }
            } else {
                await handle(packet)
            }
        }
    }

    private func finishOpening(maxCallSeconds: Int, pace: String?) async {
        guard !state.ended, !Task.isCancelled else { return }
        carPlayAttempt?.advance(.audio)
        do {
            if let audioReady {
                try await audioReady.value
                try await audio.recheckCarRoute()
            } else {
                try await prepareAudio()
            }
        } catch {
            if !Task.isCancelled { audioFailed(error as? LiveCallAudio.Failure) }
            return
        }
        guard !state.ended, !Task.isCancelled else { return }
        guard await startAudio(), !state.ended, !Task.isCancelled else { return }
        state.audioStarted(maxCallSeconds: maxCallSeconds, pace: pace)
        if !fromCar { observeMicrophone() }
        carPlayAttempt?.advance(.live)
        if muted { send(LiveCallAppMessage.mute(true)) }
        while !state.ended, !Task.isCancelled {
            guard let packet = openingAudio?.take() else {
                openingAudio = nil
                return
            }
            await handle(packet)
        }
    }

    private func prepareAudio() async throws {
        try await audio.prepare { [weak self] in
            Task { @MainActor in self?.audioFailed(.interruption) }
        }
    }

    /// The car takes up to seconds to give its microphone and speaker, so they are asked for with the
    /// place on the server and not after it. What fails is said when the call is about to need them.
    /// The microphone still opens only in `startAudio`, once the server is ready.
    private func readyCarAudio() {
        guard fromCar, audioReady == nil, !state.ended else { return }
        audioReady = Task { try await prepareAudio() }
    }

    private func handle(_ packet: LiveCallOpeningBuffer.Packet) async {
        guard !state.ended, !Task.isCancelled else { return }
        switch packet {
        case .control(let message):
            if case .ended(let reason) = message {
                endCode = reason
                carPlayAttempt?.finish(.server(.init(code: reason)), at: .server)
            }
            apply(state.receive(message, nowMs: nowMs()))
            switch message {
            case .transcript(let speaker, let text, let complete):
                if state.phase == .live { transcript?.update(speaker, text: text, complete: complete) }
            case .card, .cardState: onCard?(message)
            case .place, .placeCreate: place(message)
            default: break
            }
            if case .pace(let value, true) = message, state.pace?.current == value, state.pace?.asked == nil {
                Task { [voices] in await voices.keepPace(value) }
            }
        case .audio(let pcm):
            let attempt = carPlayAttempt
            let audible = pcm.contains { $0 != 0 }
            guard let seq = state.playback.frame(audible: audible) else { return }
            if !pcm.isEmpty { attempt?.frame(.received, signal: audible) }
            let failure = await audio.play(pcm, audible: audible) { [weak self] ms in
                attempt?.frame(.played, signal: audible)
                self?.heard(seq: seq, ms: ms)
            }
            if let failure { audioFailed(failure, rejectedPlayback: true) }
        }
    }

    private func heard(seq: Int, ms: Int) {
        guard state.phase == .live else { return }
        if let played = state.playback.heard(seq: seq, ms: ms, nowMs: nowMs()) { send(played) }
        sendOwedLater()
    }

    /// A `played` held back by the rate floor goes out once its wait passed; one timer at a time.
    private func sendOwedLater() {
        guard state.playback.owed != nil, !owedScheduled else { return }
        owedScheduled = true
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(LiveCallPlayback.playedFloorMs))
            guard let self else { return }
            self.owedScheduled = false
            guard self.state.phase == .live else { return }
            if let played = self.state.playback.due(nowMs: self.nowMs()) { self.send(played) }
            self.sendOwedLater()
        }
    }

    private func apply(_ effects: [LiveCallState.Effect]) {
        for effect in effects {
            switch effect {
            case .send(let text): send(text)
            case .interrupt: audio.interrupt(); sendOwedLater()
            case .close(let hangUp): close(hangUp: hangUp)
            }
        }
    }

    /// Decouple capture from drawing. Keep less than half a second of input levels in memory.
    private func observeMicrophone() {
        tasks.append(Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(60))
                guard let self, !Task.isCancelled, !state.ended else { return }
                let level = inputMeter.take()
                guard !muted, level > 0 || inputLevels.contains(where: { $0 > 0 }) else { continue }
                inputLevels = Array(inputLevels.suffix(7)) + [level]
            }
        })
    }

    private func startAudio() async -> Bool {
        let attempt = carPlayAttempt
        let meter = fromCar ? nil : inputMeter
        audio.setMuted(muted)
        do {
            try await audio.start(attempt: attempt, onFrame: { [weak socket = self.socket] frame, suppressed in
                if !suppressed { meter?.measure(frame) }
                let signal = !suppressed && attempt?.needsInputSignal == true && frame.contains { $0 != 0 }
                attempt?.frame(.captured, signal: signal)
                socket?.send(.data(frame)) { error in
                    if error == nil { attempt?.frame(suppressed ? .silenceSent : .sent, signal: signal) }
                }
            }, onFailure: { [weak self] failure in
                Task { @MainActor in
                    if case .playback = failure {
                        self?.audioFailed(failure, rejectedPlayback: true)
                    } else {
                        self?.audioFailed(failure)
                    }
                }
            })
            audio.setMuted(muted)
            return true
        } catch {
            if !Task.isCancelled { audioFailed(error as? LiveCallAudio.Failure, observeRoute: false) }
            return false
        }
    }

    private func audioFailed(_ failure: LiveCallAudio.Failure?, observeRoute: Bool = true, rejectedPlayback: Bool = false) {
        guard !state.ended else { return }
        if let attempt = carPlayAttempt {
            if observeRoute { audio.recordRoute(for: attempt) }
            switch failure {
            case .interruption: attempt.finish(.failed(.interrupted), at: .interruption)
            case .configuration: attempt.finish(.failed(.configurationChanged), at: .route)
            case .format: attempt.finish(.failed(.audioFormatChanged), at: .route)
            case .route: attempt.finish(.failed(.routeChanged), at: .route)
            case .routeUnavailable: attempt.finish(.failed(.routeUnavailable), at: .route)
            case .playback: attempt.finish(.failed(.playbackRejected), at: .audio)
            case .inputSetup(let problem, let recovering):
                let reason: LiveCallAttempt.Failure = switch problem {
                case .sampleRate: .inputSampleRate
                case .channelCount: .inputChannelCount
                case .converter: .inputConverter
                }
                attempt.finish(.failed(reason), at: recovering ? .recovery : .audio)
            case .input(let problem): attempt.finish(.failed(problem == .missingTap ? .missingTap : .captureConversion), at: .audio)
            case nil: attempt.finish(.failed(.audioSetup))
            }
        }
        endCode = rejectedPlayback && !fromCar ? "playback" : "audio"
        apply(rejectedPlayback ? state.rejectPlayback() : state.fail(LiveCallWords.ended("audio")))
    }

    /// Closes the microphone and the socket. After `hangup` the socket closes once it went out.
    private func close(hangUp: Bool) {
        transcript = nil
        for task in tasks { task.cancel() }
        tasks = []
        audioReady?.cancel()
        audioReady = nil
        openingAudio = nil
        pathMonitor?.cancel()
        pathMonitor = nil
        audio.stop()
        _ = inputMeter.take()
        inputLevels.removeAll()
        let socket = socket, session = urlSession
        self.socket = nil
        urlSession = nil
        guard let socket else { return }
        let shut = {
            socket.cancel(with: .normalClosure, reason: nil)
            session?.finishTasksAndInvalidate()
        }
        if hangUp { socket.send(.string(LiveCallAppMessage.hangup)) { _ in shut() } } else { shut() }
    }

    private func send(_ text: String) {
        socket?.send(.string(text)) { _ in }
    }

    private func nowMs() -> Int {
        let elapsed = ContinuousClock.now - clock
        return Int(elapsed.components.seconds * 1000 + elapsed.components.attoseconds / 1_000_000_000_000_000)
    }
}
