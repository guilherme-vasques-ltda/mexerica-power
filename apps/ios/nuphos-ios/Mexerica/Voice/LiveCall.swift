import AVFoundation
import Foundation
import Observation

/// What a call with the person's own Bot sends from its live area: the model and voice it saved, if any.
struct BotLiveCall: Equatable {
    let model: String?
    let voice: String?
}

/// One live call with the Bot of an open chat, carried by our server's relay (MEP-198). The app only talks to
/// our server: the provider, its key and the call's instructions stay there. Audio and what is said are never
/// written down or logged.
@MainActor @Observable
final class LiveCall: Identifiable {
    enum Shown: Equatable {
        case connecting, listening, speaking, botWorking, approvalWaiting, ended
    }

    let id = UUID()
    let chat: ChatSession
    let provider: String
    private(set) var state = LiveCallState()
    private(set) var muted = false
    /// Google's terms must be accepted before this Gemini call can open; the screen asks.
    private(set) var needsTerms = false
    /// The person has yet to say whether this Gemini call may reach their Bot; the screen asks once.
    private(set) var asksBot = false

    private let token: String
    private let userID: String?
    private let silenceSeconds: Int?
    /// Whether the choice to let the Bot join is read before the call opens, until it is read or answered.
    private var readsBot: Bool
    /// The person's own Bot calls with its saved live voice and silence; a refusal ends the call, never retried with other picks.
    private let botSettings: BotLiveCall?
    private let audio: LiveCallAudio
    private var socket: URLSessionWebSocketTask?
    private var urlSession: URLSession?
    private var tasks: [Task<Void, Never>] = []
    private var owedScheduled = false
    private let clock = ContinuousClock.now

    init(chat: ChatSession, token: String, provider: String, userID: String?, silenceSeconds: Int?, readsBot: Bool = false,
         fromCar: Bool = false, botSettings: BotLiveCall? = nil) {
        audio = LiveCallAudio(fromCar: fromCar)
        self.botSettings = fromCar ? nil : botSettings
        self.readsBot = readsBot
        self.chat = chat
        self.token = token
        self.provider = provider
        self.userID = userID
        self.silenceSeconds = silenceSeconds
    }

    var shown: Shown {
        switch state.phase {
        case .connecting: return .connecting
        case .ended: return .ended
        case .live:
            if state.playback.playing { return .speaking }
            if cardWaiting { return .approvalWaiting }
            if chat.isStreaming || chat.submitting { return .botWorking }
            return .listening
        }
    }

    var failure: String? { if case .ended(let why) = state.phase { why } else { nil } }
    /// The code the call ended with, for a screen that words it itself: a refusal of the server, the reason it
    /// sent, or what failed on this side. nil while the call goes on and when the person hung up.
    private(set) var endCode: String?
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
        if state.phase == .live { send(LiveCallAppMessage.mute(muted)) }
    }

    // MARK: Opening and closing

    func start() {
        guard tasks.isEmpty, !state.ended else { return }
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
                if allowed { return apply(state.fail(String(localized: "Could not save your choice"))) }
            }
            await open()
        }]
    }

    func hangUp() { apply(state.hangUp()) }

    private func open() async {
        guard await AVAudioApplication.requestRecordPermission() else {
            endCode = "microphone"
            return apply(state.fail(String(localized: "Allow the microphone for Mexerica in the Settings app to call.")))
        }
        let saved = LiveCallChoice(userID: userID, provider: provider)
        let callId: String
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
            if let botSettings {
                callId = try await openCall(model: botSettings.model ?? saved.model, voice: botSettings.voice ?? saved.voice)
            } else {
                do {
                    callId = try await openCall(model: saved.model, voice: saved.voice)
                } catch let refusal as LiveCallRefusal where ["voice_model_unavailable", "voice_voice_unavailable"].contains(refusal.code) {
                    callId = try await openCall(model: nil, voice: nil)
                }
            }
        } catch {
            if LiveCallModel.asksForGeminiTerms(error) { needsTerms = true } else { fail(error) }
            return
        }
        guard !state.ended, !Task.isCancelled else { return }
        do {
            let (session, socket) = try LiveCallAPI.socket(callId: callId, teamId: chat.teamId, token: token)
            urlSession = session
            self.socket = socket
            socket.resume()
            tasks.append(Task { await receive(socket) })
            tasks.append(Task {
                try? await Task.sleep(for: .seconds(LiveCallState.readySeconds))
                if !Task.isCancelled, state.phase == .connecting {
                    endCode = "unreachable"
                    apply(state.fail(LiveCallWords.ended("unreachable")))
                }
            })
        } catch {
            fail(error)
        }
    }

    private func openCall(model: String?, voice: String?) async throws -> String {
        let body = LiveCallModel.callBody(sessionId: chat.sessionId, provider: provider, model: model, voice: voice,
                                          language: LiveCallAPI.language, silenceSeconds: silenceSeconds,
                                          useBotSettings: botSettings != nil)
        return try await LiveCallAPI.openCall(teamId: chat.teamId, body: body, token: token)
    }

    private func fail(_ error: Error) {
        endCode = (error as? LiveCallRefusal)?.code ?? "unreachable"
        apply(state.fail((error as? LiveCallRefusal)?.errorDescription ?? LiveCallWords.ended("unreachable")))
    }

    // MARK: The server's messages

    private func receive(_ socket: URLSessionWebSocketTask) async {
        while !Task.isCancelled {
            let message: URLSessionWebSocketTask.Message
            do { message = try await socket.receive() } catch {
                if !Task.isCancelled {
                    endCode = "dropped"
                    apply(state.dropped())
                }
                return
            }
            switch message {
            case .string(let text):
                // A message this app does not know is ignored: a newer server may say more.
                if let parsed = LiveCallServerMessage.parse(text) {
                    if case .ended(let reason) = parsed, !state.ended { endCode = reason }
                    apply(state.receive(parsed, nowMs: nowMs()))
                }
            case .data(let pcm):
                guard let seq = state.playback.frame() else { continue }
                audio.play(pcm) { [weak self] ms in
                    Task { @MainActor in self?.heard(seq: seq, ms: ms) }
                }
            @unknown default:
                continue
            }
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
            case .startAudio: startAudio()
            case .interrupt: audio.interrupt(); sendOwedLater()
            case .close(let hangUp): close(hangUp: hangUp)
            }
        }
    }

    private func startAudio() {
        do {
            try audio.start(onFrame: { [weak socket = self.socket] frame in
                socket?.send(.data(frame)) { _ in }
            }, onFailure: { [weak self] in
                Task { @MainActor in
                    guard let self else { return }
                    self.endCode = "audio"
                    self.apply(self.state.fail(LiveCallWords.ended("audio")))
                }
            })
            audio.setMuted(muted)
            if muted { send(LiveCallAppMessage.mute(true)) }
        } catch {
            endCode = "audio"
            apply(state.fail(LiveCallWords.ended("audio")))
        }
    }

    /// Closes the microphone and the socket. After `hangup` the socket closes once it went out.
    private func close(hangUp: Bool) {
        for task in tasks { task.cancel() }
        tasks = []
        audio.stop()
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
