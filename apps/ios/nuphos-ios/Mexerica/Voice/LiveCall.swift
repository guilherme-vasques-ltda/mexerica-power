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
    private var dispatch = LiveCallDispatch()
    private var refusals = LiveCallRefusals()
    /// A response the call asked for was refused: what it would have said is told once more.
    private var retell = false
    private var updates: [String] = []
    private var lastAnswer: String?
    /// The waiting cards as last polled, only to notice a change; decisions read the live chat.
    private var cardIDs: [String] = []
    /// The waiting cards and every tool part of the chat: a card that came and went still changes it.
    private var cardSignature: [String] = []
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
        cardSignature = waitingCards().map(\.signature) + ["|"] + toolIDs()
        lastAnswer = latestAnswer()
        startedAt = Date()
        lastSound = Date()
        phase = .live
        trackMessages()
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
            turn.speechStarted(waiting: liveCards().map(\.signature))
            dispatch.newTurn()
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
            _ = liveCards()
            turn.committed()
            dispatch.personConfirmed()
            lastSound = Date()
        case .responseCreated(let id):
            dispatch.created(id)
            refusals.responseCreated()
            activeResponse = id ?? ""
            awaitingResponse = false
        case .responseDone(let id, let status):
            if activeResponse == (id ?? "") { activeResponse = nil }
            let calls = dispatch.done(id, status: status)
            for call in calls { toolTurns.called(call.callId, response: id, reads: call.reads) }
            for call in calls { run(call.name, LiveCallRead.arguments(call.arguments), callId: call.callId) }
            if toolTurns.responseEnded(id) { continueResponse() }
            flushUpdates()
        case .audio(let pcm, let response):
            guard response == nil || response != droppedResponse else { return }
            audio.play(pcm)
            playing = true
            lastSound = Date()
        case .functionCall(let callId, let name, let arguments, let response):
            dispatch.called(.init(callId: callId, name: name, arguments: arguments), response: response)
        case .failure(let failure):
            // Only the category is read. A refused event of ours must not leave the call waiting for a response
            // that never comes: the Bot's news and the silence limit work again, and a fatal error ends the call.
            switch refusals.failed(failure) {
            case .ignore: break
            case .end: hangUp(failure.endsCall ? failure.message : LiveCallFailure.rejected.message)
            case .recover:
                if awaitingResponse { retell = true }
                awaitingResponse = false
                dispatch.refused()
                lastSound = Date()
                flushUpdates()
            }
        case .ready, .other:
            break
        }
    }

    private func send(_ text: String) {
        socket?.send(.string(text)) { _ in }
    }

    private func requestResponse(tools: Bool = true) {
        awaitingResponse = true
        send(LiveCallSend.responseCreate(tools: tools))
    }

    /// The response after tool answers. After anything read from the chat or the Bot the voice may only speak:
    /// what was read is data, and only a new turn of the person leads to an act.
    private func continueResponse() {
        let afterRead = toolTurns.finishedAfterRead
        if afterRead { turn.clear() }
        dispatch.continued(afterRead: afterRead)
        requestResponse(tools: !afterRead)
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
            answer(callId, LiveCallRead.status(working: chat.isStreaming || chat.submitting, waiting: liveCards()))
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
        if toolTurns.answered(callId) { continueResponse() }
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

    /// The id of every tool part in the chat, answered or not.
    private func toolIDs() -> [String] {
        chat.messages.flatMap(\.parts).compactMap { part -> String? in
            guard case .tool(let tool) = part else { return nil }
            return tool.toolCallId
        }
    }

    /// Every unanswered approval card of the chat, oldest first, read from the live chat now. A card whose id any other
    /// tool part of the chat also carries stays in the app.
    private func waitingCards() -> [LiveCallCard] {
        let ids = toolIDs()
        return chat.messages.filter { $0.role == .assistant }.flatMap { message in
            message.parts.compactMap { part -> LiveCallCard? in
                guard case .tool(let tool) = part, tool.state == .approvalRequested else { return nil }
                let reason = tool.authorization?["reason"]?.stringValue
                let what = [tool.displayLabel, reason].compactMap { $0 }.joined(separator: " — ")
                let kind = tool.kind
                let oneTime = tool.secretRequest == nil && kind != .plan && kind != .question
                    && tool.input?["category"] == nil && tool.approval?.approved == nil
                let encoded = (tool.input.flatMap { try? Self.inputEncoder.encode($0) }).map { String(decoding: $0, as: UTF8.self) }
                let allowed = LiveCallCard.voiceCanAllow(toolName: tool.toolName, input: encoded ?? tool.inputText,
                                                         rawText: encoded == nil ? "" : tool.inputText, oneTime: oneTime)
                let unique = ids.filter { $0 == tool.toolCallId }.count == 1
                let signature = LiveCallCard.signature(id: tool.toolCallId, approval: tool.approval?.id, toolName: tool.toolName,
                                                       input: encoded, rawText: tool.inputText)
                return LiveCallCard(id: tool.toolCallId, what: LiveCallModel.clip(what, 300), voiceCanAllow: allowed && unique,
                                    signature: signature)
            }
        }
    }

    /// `answer_approval`, judged on the live chat. The heard turn is used up before anything is sent, and the
    /// card is checked again to be still waiting right before it is allowed once.
    private func allowOnce(_ card: String) -> LiveCallApprovalVerdict {
        let waiting = liveCards()
        let verdict = LiveCallApprovalVerdict.decide(card: card, waiting: waiting, heard: turn.heard)
        guard verdict == .allow else { return verdict }
        turn.clear()
        guard chat.canReply else { return .appOnly }
        // The same id with another approval, tool or input is not the card the person heard.
        let last = LiveCallApprovalVerdict.recheck(judged: waiting[0], now: liveCards())
        guard last == .allow else { return last }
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

        _ = liveCards()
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
        guard !updates.isEmpty || retell, phase == .live, !ending, !personSpeaking, activeResponse == nil,
              !awaitingResponse, !toolTurns.waiting else { return }
        for update in updates { send(LiveCallSend.botUpdate(update)) }
        updates = []
        retell = false
        turn.clear()
        dispatch.botUpdate()
        requestResponse(tools: false)
    }

    /// Reads the waiting cards from the live chat. Any card added, removed or answered since the last read moves
    /// the turn revision, so the turn being heard cannot allow, and queues news of the new cards.
    private func liveCards() -> [LiveCallCard] {
        let waiting = waitingCards()
        let signature = waiting.map(\.signature) + ["|"] + toolIDs()
        guard signature != cardSignature else { return waiting }
        let known = Set(cardIDs)
        cardIDs = waiting.map(\.id)
        cardSignature = signature
        turn.cardsChanged()
        for card in waiting where !known.contains(card.id) {
            let allowable = card.voiceCanAllow && waiting.count == 1
            updates.append("An approval card is waiting. card: \(card.id); what: \(allowable ? card.what : LiveCallCard.appOnlyWhat); "
                           + "voice_can_allow: \(allowable)")
        }
        return waiting
    }

    /// Reads the cards on every change of the chat's messages, between the 250 ms polls. The hook runs just before
    /// each change, so it sees the state every earlier change left; the read after the last change is scheduled.
    private func trackMessages() {
        guard phase == .live else { return }
        withObservationTracking {
            _ = chat.messages
        } onChange: { [weak self] in
            MainActor.assumeIsolated {
                guard let self, self.phase == .live else { return }
                _ = self.liveCards()
                self.trackMessages()
            }
            Task { @MainActor [weak self] in
                guard let self, self.phase == .live else { return }
                _ = self.liveCards()
            }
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
