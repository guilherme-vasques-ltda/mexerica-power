import AVFoundation
import Foundation
import Observation

/// One live call with the Bot of an open chat (MEP-184). The voice model only carries the person's words to
/// the Bot through the chat, reads the Bot's answers back and may allow a simple approval once when asked
/// out loud. Audio, the call's secret and what is said are never written down or logged.
@MainActor @Observable
final class LiveCall: Identifiable {
    enum Phase: Equatable {
        case connecting
        case live
        case ended(String?)
    }

    enum Shown: Equatable {
        case connecting, listening, speaking, botWorking, approvalWaiting, ended
    }

    let id = UUID()
    let chat: ChatSession
    private(set) var phase: Phase = .connecting
    private(set) var muted = false
    private(set) var playing = false

    private let token: String
    private let provider: String
    private let userID: String?
    private let audio = LiveCallAudio()
    private var socket: URLSessionWebSocketTask?
    private var urlSession: URLSession?
    private var tasks: [Task<Void, Never>] = []
    private var startedAt = Date()
    private var lastSound = Date()
    private var limits = (maxCall: 1800, silence: 60)

    private var personSpeaking = false
    /// The one card that was waiting when the person started their last turn; dropped when the waiting
    /// cards change, when a Bot update goes in, and when an answer uses it.
    private var turn = LiveCallHeardTurn()
    private var activeResponse: String?
    private var awaitingResponse = false
    private var droppedResponse: String?
    private var toolTurns = LiveCallToolTurns()
    private var updates: [String] = []
    private var lastAnswer: String?
    /// The waiting cards as last polled, only to notice a change; decisions read the live chat.
    private var cardIDs: [String] = []
    private var ending = false

    init(chat: ChatSession, token: String, provider: String, userID: String?) {
        self.chat = chat
        self.token = token
        self.provider = provider
        self.userID = userID
    }

    var shown: Shown {
        switch phase {
        case .connecting: return .connecting
        case .ended: return .ended
        case .live:
            if playing { return .speaking }
            if !cardIDs.isEmpty { return .approvalWaiting }
            if chat.isStreaming || chat.submitting { return .botWorking }
            return .listening
        }
    }

    var failure: String? { if case .ended(let message) = phase { message } else { nil } }

    func toggleMute() {
        muted.toggle()
        audio.setMuted(muted)
    }

    // MARK: Opening and closing

    func start() {
        guard tasks.isEmpty else { return }
        tasks.append(Task { await open() })
    }

    private func open() async {
        guard await AVAudioApplication.requestRecordPermission() else {
            return hangUp(String(localized: "Allow the microphone for Mexerica in the Settings app to call."))
        }
        let saved = LiveCallChoice(userID: userID, provider: provider)
        let session: LiveCallSession
        do {
            do {
                session = try await LiveCallAPI.session(provider: provider, model: saved.model, voice: saved.voice,
                                                        language: LiveCallAPI.language, token: token)
            } catch let refusal as LiveCallRefusal where refusal.asksForDefault {
                session = try await LiveCallAPI.session(provider: provider, model: nil, voice: nil, language: LiveCallAPI.language, token: token)
            }
        } catch {
            return hangUp((error as? LiveCallRefusal)?.errorDescription ?? LiveCallRefusal(code: nil).errorDescription)
        }
        guard phase == .connecting, let url = session.socketURL else { return }
        limits = (session.maxCallSeconds, session.silenceSeconds)

        var request = URLRequest(url: url)
        request.setValue("Bearer \(session.secret)", forHTTPHeaderField: "Authorization")
        let urlSession = URLSession(configuration: .ephemeral, delegate: LiveCallNoRedirect.shared, delegateQueue: nil)
        let socket = urlSession.webSocketTask(with: request)
        socket.maximumMessageSize = 4 * 1024 * 1024
        self.urlSession = urlSession
        self.socket = socket
        socket.resume()
        tasks.append(Task { await receive(socket) })

        do {
            try audio.start { [weak socket] chunk in
                socket?.send(.string(LiveCallSend.audio(chunk))) { _ in }
            }
        } catch {
            return hangUp(String(localized: "Could not open the microphone."))
        }
        audio.setMuted(muted)
        cardIDs = waitingCards().map(\.id)
        lastAnswer = latestAnswer()
        startedAt = Date()
        lastSound = Date()
        phase = .live
        tasks.append(Task { await watch() })
    }

    /// Ends the call and closes the microphone and the socket. Safe to call more than once.
    func hangUp(_ message: String? = nil) {
        if case .ended = phase { return }
        phase = .ended(message)
        playing = false
        for task in tasks { task.cancel() }
        tasks = []
        audio.stop()
        socket?.cancel(with: .normalClosure, reason: nil)
        socket = nil
        urlSession?.invalidateAndCancel()
        urlSession = nil
    }

    // MARK: The provider's events

    private func receive(_ socket: URLSessionWebSocketTask) async {
        while !Task.isCancelled {
            let message: URLSessionWebSocketTask.Message
            do { message = try await socket.receive() } catch {
                if !Task.isCancelled { hangUp(ending ? nil : LiveCallFailure.connection.message) }
                return
            }
            guard case .string(let text) = message else { continue }
            handle(LiveCallEvent.parse(text))
        }
    }

    private func handle(_ event: LiveCallEvent) {
        if case .ended = phase { return }
        switch event {
        case .speechStarted:
            personSpeaking = true
            noticeCardChange()
            turn.speechStarted(waiting: waitingCards().map(\.id))
            lastSound = Date()
            audio.interrupt()
            playing = false
            if let activeResponse {
                droppedResponse = activeResponse
                send(LiveCallSend.responseCancel())
            }
        case .speechStopped:
            personSpeaking = false
            lastSound = Date()
        case .committed:
            personSpeaking = false
            noticeCardChange()
            turn.committed(waiting: waitingCards().map(\.id))
            lastSound = Date()
        case .responseCreated(let id):
            activeResponse = id ?? ""
            awaitingResponse = false
        case .responseDone(let id):
            if activeResponse == (id ?? "") { activeResponse = nil }
            if toolTurns.responseEnded(id) { requestResponse() }
            flushUpdates()
        case .audio(let pcm, let response):
            guard response == nil || response != droppedResponse else { return }
            audio.play(pcm)
            playing = true
            lastSound = Date()
        case .functionCall(let callId, let name, let arguments, let response):
            toolTurns.called(callId, response: response)
            run(name, LiveCallRead.arguments(arguments), callId: callId)
        case .failure(let failure):
            if failure == .limited || failure == .refused { hangUp(failure.message) }
        case .ready, .other:
            break
        }
    }

    private func send(_ text: String) {
        socket?.send(.string(text)) { _ in }
    }

    private func requestResponse() {
        awaitingResponse = true
        send(LiveCallSend.responseCreate())
    }

    // MARK: The operator's tools

    private func run(_ name: String, _ arguments: [String: Any], callId: String) {
        switch name {
        case "send_to_bot":
            let text = (arguments["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if text.isEmpty { answer(callId, ["error": "empty"]) }
            else if !canWrite || !chat.canSubmit { answer(callId, ["error": "cannot_send_now"]) }
            else {
                chat.send(String(text.prefix(8000)))
                answer(callId, ["sent": true])
            }
        case "bot_status":
            answer(callId, LiveCallRead.status(working: chat.isStreaming || chat.submitting, waiting: waitingCards()))
        case "recent_messages":
            answer(callId, LiveCallRead.recentMessages(lines(), count: (arguments["count"] as? NSNumber)?.intValue))
        case "answer_approval":
            answer(callId, allowOnce(arguments["card"] as? String ?? "").output)
        case "end_call":
            ending = true
            send(LiveCallSend.functionOutput(callId: callId, output: ["ending": true]))
            tasks.append(Task {
                let deadline = Date().addingTimeInterval(3)
                try? await Task.sleep(for: .milliseconds(300))
                while audio.isPlaying, Date() < deadline { try? await Task.sleep(for: .milliseconds(100)) }
                hangUp()
            })
        default:
            answer(callId, ["error": "unknown_tool"])
        }
    }

    private func answer(_ callId: String, _ output: [String: Any]) {
        send(LiveCallSend.functionOutput(callId: callId, output: output))
        if toolTurns.answered(callId) { requestResponse() }
    }

    private var canWrite: Bool { chat.loaded && !chat.readOnly && !chat.fromDevice && chat.loadError == nil }

    // MARK: The chat, read for the call

    private func lines() -> [LiveCallRead.Line] {
        chat.messages.compactMap { message in
            guard !message.isUnreadable, message.role != .system else { return nil }
            return LiveCallRead.Line(fromPerson: message.role == .user, text: Self.text(of: message))
        }
    }

    private static func text(of message: ChatMessage) -> String {
        message.parts.compactMap { if case .text(let part) = $0 { part.text } else { nil } }.joined(separator: "\n")
    }

    /// The newest finished answer of the Bot, nil while it is still writing.
    private func latestAnswer() -> String? {
        guard let last = chat.messages.last(where: { $0.role == .assistant && !$0.isUnreadable }) else { return nil }
        let text = Self.text(of: last).trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : last.id + "\u{0}" + text
    }

    private static let inputEncoder: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        return encoder
    }()

    /// Every unanswered approval card of the chat, oldest first, read from the live chat now.
    private func waitingCards() -> [LiveCallCard] {
        chat.messages.filter { $0.role == .assistant }.flatMap { message in
            message.parts.compactMap { part -> LiveCallCard? in
                guard case .tool(let tool) = part, tool.state == .approvalRequested else { return nil }
                let reason = tool.authorization?["reason"]?.stringValue
                let what = [tool.displayLabel, reason].compactMap { $0 }.joined(separator: " — ")
                let kind = tool.kind
                let oneTime = tool.secretRequest == nil && kind != .plan && kind != .question
                    && tool.input?["category"] == nil && tool.approval?.approved == nil
                let input = (tool.input.flatMap { try? Self.inputEncoder.encode($0) }).map { String(decoding: $0, as: UTF8.self) } ?? tool.inputText
                return LiveCallCard(id: tool.toolCallId, what: LiveCallModel.clip(what, 300),
                                    voiceCanAllow: LiveCallCard.voiceCanAllow(toolName: tool.toolName, input: input, oneTime: oneTime))
            }
        }
    }

    /// `answer_approval`, judged on the live chat. The heard turn is used up before anything is sent, and the
    /// card is checked again to be still waiting right before it is allowed once.
    private func allowOnce(_ card: String) -> LiveCallApprovalVerdict {
        let verdict = LiveCallApprovalVerdict.decide(card: card, waiting: waitingCards(), heard: turn.heard)
        guard verdict == .allow else { return verdict }
        turn.clear()
        guard chat.canReply else { return .appOnly }
        guard waitingCards().map(\.id) == [card] else { return .noSuchCard }
        chat.decide(toolCallId: card, .once)
        return .allow
    }

    // MARK: Bot updates and limits

    private func watch() async {
        while !Task.isCancelled, phase == .live {
            observe()
            try? await Task.sleep(for: .milliseconds(250))
        }
    }

    private func observe() {
        playing = audio.isPlaying
        if playing { lastSound = Date() }

        noticeCardChange()
        if !chat.isStreaming, !chat.submitting, let answer = latestAnswer(), answer != lastAnswer {
            lastAnswer = answer
            updates.append("The Bot answered: " + (answer.split(separator: "\u{0}", maxSplits: 1).last.map(String.init) ?? ""))
        }
        flushUpdates()

        let elapsed = Date().timeIntervalSince(startedAt)
        if elapsed >= Double(limits.maxCall) { return hangUp(String(localized: "The call reached its time limit.")) }
        let quiet = !personSpeaking && !playing && activeResponse == nil && !awaitingResponse
        if quiet, Date().timeIntervalSince(lastSound) >= Double(limits.silence) {
            hangUp(String(localized: "The call ended after a long silence."))
        }
    }

    /// News from the Bot goes in only while nobody is talking and no answer is being made.
    private func flushUpdates() {
        guard !updates.isEmpty, phase == .live, !ending, !personSpeaking, activeResponse == nil,
              !awaitingResponse, !toolTurns.waiting else { return }
        for update in updates { send(LiveCallSend.botUpdate(update)) }
        updates = []
        turn.clear()
        requestResponse()
    }

    /// Any card added, removed or answered drops the turn being heard and queues news of the new cards.
    private func noticeCardChange() {
        let waiting = waitingCards()
        guard waiting.map(\.id) != cardIDs else { return }
        let known = Set(cardIDs)
        cardIDs = waiting.map(\.id)
        turn.cardsChanged()
        for card in waiting where !known.contains(card.id) {
            updates.append("An approval card is waiting. card: \(card.id); what: \(card.what); "
                           + "voice_can_allow: \(card.voiceCanAllow && waiting.count == 1)")
        }
    }
}

/// The live call choices saved on this phone, one set per account and provider.
struct LiveCallChoice {
    private static let prefix = "mexerica.voice.live"
    let userID: String?
    let provider: String

    var model: String? { value("model") }
    var voice: String? { value("voice") }

    func setModel(_ model: String) { set(model, "model") }
    func setVoice(_ voice: String) { set(voice, "voice") }

    static func provider(for userID: String?, offered: [String]) -> String? {
        let saved = userID.flatMap { UserDefaults.standard.string(forKey: "\(prefix).provider.\($0)") }
        return LiveCallModel.pick(saved: saved, offered: offered, fallback: nil)
    }

    static func setProvider(_ provider: String, for userID: String?) {
        guard let userID else { return }
        UserDefaults.standard.set(provider, forKey: "\(prefix).provider.\(userID)")
    }

    private func value(_ name: String) -> String? {
        guard let userID else { return nil }
        return UserDefaults.standard.string(forKey: "\(Self.prefix).\(name).\(provider).\(userID)")
    }

    private func set(_ value: String, _ name: String) {
        guard let userID else { return }
        UserDefaults.standard.set(value, forKey: "\(Self.prefix).\(name).\(provider).\(userID)")
    }
}
