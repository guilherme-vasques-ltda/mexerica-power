import Foundation

/// The bot's WhatsApp calls under `/mexerica-whatsapp`, with the app's own sign-in: the server refuses a
/// CLI, bot or run token, so a bot never links its own number. Redirects are refused, never followed.
struct MexericaWhatsappAPI: MexericaWhatsappServer, MexericaWhatsappContactsServer {
    let token: String
    let teamId: String
    let botId: String

    private var bot: String { "mexerica-whatsapp/\(teamId)/bots/\(botId)" }

    func capabilities() async throws -> MexericaWhatsapp.Capabilities? {
        do {
            return MexericaWhatsapp.capabilities(try await send("GET", "mexerica-whatsapp/capabilities").body)
        } catch let refused as MexericaWhatsapp.Refused where refused.status == 404 {
            return nil
        }
    }

    func number() async throws -> MexericaWhatsapp.Number { try Self.number(await send("GET", bot).body) }

    func acceptRisk(version: Int) async throws -> MexericaWhatsapp.Number {
        try Self.number(await send("POST", "\(bot)/risk", ["version": version]).body)
    }

    func startPairing() async throws -> MexericaWhatsapp.Number { try Self.number(await send("POST", "\(bot)/pair", [:]).body) }

    func pairingCode(phone: String) async throws -> String {
        guard let code = try await send("POST", "\(bot)/pair/code", ["phone": phone]).body?["code"]?.stringValue else {
            throw MexericaWhatsapp.Refused(status: 200, code: nil)
        }
        return code
    }

    func pairingEvents() -> AsyncThrowingStream<MexericaWhatsapp.PairingEvent, Error> {
        let request = request("GET", "\(bot)/pair/events", body: nil, accept: "text/event-stream")
        let events = SSEClient.events(for: request, idleTimeout: .seconds(45))
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    for try await event in events {
                        if let parsed = MexericaWhatsapp.pairingEvent(name: event.event, data: event.data) { continuation.yield(parsed) }
                    }
                    continuation.finish()
                } catch { continuation.finish(throwing: error) }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    func saveSettings(_ patch: [String: Any]) async throws -> MexericaWhatsapp.Number {
        try Self.number(await send("PATCH", "\(bot)/settings", patch).body)
    }

    func transcriptionOffer() async throws -> MexericaWhatsapp.TranscriptionOffer? {
        do {
            return MexericaWhatsapp.transcriptionOffer(try await send("GET", "agent/mexerica-transcription/capabilities").body)
        } catch let refused as MexericaWhatsapp.Refused where refused.status == 404 {
            return nil
        }
    }

    func transcription() async throws -> MexericaWhatsapp.Transcription? {
        do {
            return MexericaWhatsapp.transcription(try await send("GET", "\(bot)/transcription").body)
        } catch let refused as MexericaWhatsapp.Refused where refused.status == 404 {
            return nil
        }
    }

    func saveTranscription(_ patch: [String: Any]) async throws -> MexericaWhatsapp.Transcription {
        let answer = try await send("PUT", "\(bot)/transcription", patch)
        guard let saved = MexericaWhatsapp.transcription(answer.body, pending: answer.status == 202) else {
            throw MexericaWhatsapp.Refused(status: answer.status, code: nil)
        }
        return saved
    }

    func contacts(cursor: String?) async throws -> MexericaWhatsapp.ContactPage? {
        let query = cursor.map { "?cursor=\(Self.encoded($0))" } ?? ""
        do {
            guard let page = MexericaWhatsapp.contactPage(try await send("GET", "\(bot)/contacts\(query)").body) else {
                throw MexericaWhatsapp.Refused(status: 200, code: nil)
            }
            return page
        } catch let refused as MexericaWhatsapp.Refused where refused.status == 404 {
            return nil
        }
    }

    func markContact(_ id: String, marked: Bool) async throws -> MexericaWhatsapp.Contact {
        guard let contact = MexericaWhatsapp.contact(try await send("PATCH", "\(bot)/contacts/\(Self.encoded(id))", ["marked": marked]).body) else {
            throw MexericaWhatsapp.Refused(status: 200, code: nil)
        }
        return contact
    }

    private static func encoded(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-._~"))) ?? value
    }

    func disconnect(local: Bool) async throws -> (number: MexericaWhatsapp.Number, result: String) {
        let body = try await send("DELETE", local ? "\(bot)?local=true" : bot).body
        return (try Self.number(body), MexericaWhatsapp.disconnectResult(body))
    }

    private static func number(_ body: JSONValue?) throws -> MexericaWhatsapp.Number {
        guard let number = MexericaWhatsapp.number(body) else { throw MexericaWhatsapp.Refused(status: 200, code: nil) }
        return number
    }

    private func request(_ method: String, _ path: String, body: Data?, accept: String = "application/json") -> URLRequest {
        var parts = path.split(separator: "?", maxSplits: 1).map(String.init)
        var components = URLComponents(url: NuphosAPI.baseURL(for: token).appending(path: parts.removeFirst()), resolvingAgainstBaseURL: false)!
        if let query = parts.first { components.percentEncodedQuery = query }
        var request = MexericaNoRedirect.request(method, components.url!, token: token, headers: [
            "accept": accept,
            "x-atlas-client": AgentChatAPI.clientVersion,
            "x-nuphos-ai-consent-version": AccountAPI.aiConsentVersion,
        ], body: body ?? Data())
        if body == nil {
            request.httpBody = nil
            request.setValue(nil, forHTTPHeaderField: "content-type")
        }
        return request
    }

    /// An expired sign-in reads as `session_required`, like the bot's chat settings.
    private func send(_ method: String, _ path: String, _ json: [String: Any]? = nil) async throws -> (status: Int, body: JSONValue?) {
        do {
            return try await sending(method, path, json)
        } catch NuphosAPI.Failure.unauthorized {
            throw MexericaWhatsapp.Refused(status: 401, code: "session_required")
        } catch NuphosAPI.Failure.reauthRequired {
            throw MexericaWhatsapp.Refused(status: 403, code: "session_required")
        }
    }

    private func sending(_ method: String, _ path: String, _ json: [String: Any]?) async throws -> (status: Int, body: JSONValue?) {
        let body = try json.map { try JSONSerialization.data(withJSONObject: $0) }
        return try await StepUp.retrying(token: token) {
            let (data, http) = try await MexericaNoRedirect.data(for: request(method, path, body: body))
            if http.statusCode == 401 { throw NuphosAPI.Failure.unauthorized }
            if http.statusCode == 403, NuphosAPI.needsStepUp(data) { throw NuphosAPI.Failure.reauthRequired }
            let value = try? JSONDecoder().decode(JSONValue.self, from: data)
            guard http.statusCode == 200 || http.statusCode == 202 else {
                throw MexericaWhatsapp.Refused(status: http.statusCode, code: (value?["error"] ?? value)?["code"]?.stringValue)
            }
            return (http.statusCode, value)
        }
    }
}
