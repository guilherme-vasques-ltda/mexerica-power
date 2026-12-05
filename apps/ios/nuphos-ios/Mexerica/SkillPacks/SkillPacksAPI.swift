import Foundation

/// `/teams/:teamId/mexerica-skill-packs` with the session's token, as `ConnectorsAPI` calls the server.
enum SkillPacksAPI {
    enum Failure: LocalizedError {
        /// 409 `skill_pack_unknown_commit` or `skill_pack_review_required`: the review is gone or stale; review the pack again.
        case reviewAgain
        /// 409 `skill_pack_busy`: these skills are being changed elsewhere right now.
        case busy

        var errorDescription: String? {
            switch self {
            case .reviewAgain: String(localized: "This review is no longer valid. Review the changes again before continuing.")
            case .busy: String(localized: "These skills are being changed right now. Try again in a few minutes.")
            }
        }
    }

    /// Off unless the server announces packs; an older server answers 404, and any error leaves them off too.
    static func available(token: String, teamId: String) async -> Bool {
        guard let data = try? await raw("GET", teamId, "capabilities", scope: nil, token: token, body: Empty?.none) else { return false }
        return SkillPacks.capabilities(data)
    }

    static func packs(token: String, teamId: String, scope: SkillPackScope) async throws -> [SkillPack] {
        SkillPacks.packs(try await raw("GET", teamId, "", scope: scope, token: token, body: Empty?.none))
    }

    static func preview(token: String, teamId: String, scope: SkillPackScope, packId: String) async throws -> SkillPackPreview {
        let data = try await raw("POST", teamId, "\(packId)/preview", scope: scope, token: token, body: Empty())
        guard let preview = SkillPacks.preview(data) else { throw NuphosAPI.Failure.invalidResponse }
        return preview
    }

    static func install(token: String, teamId: String, scope: SkillPackScope, packId: String, request: SkillPackInstallRequest) async throws -> [String] {
        SkillPacks.names(try await raw("POST", teamId, "\(packId)/install", scope: scope, token: token, body: request), key: "installed")
    }

    static func updates(token: String, teamId: String, scope: SkillPackScope, packId: String) async throws -> SkillPackUpdateCheck {
        SkillPacks.updates(try await raw("POST", teamId, "\(packId)/updates", scope: scope, token: token, body: Empty()))
    }

    static func update(token: String, teamId: String, scope: SkillPackScope, packId: String, request: SkillPackUpdateRequest) async throws -> [String] {
        SkillPacks.names(try await raw("POST", teamId, "\(packId)/update", scope: scope, token: token, body: request), key: "updated")
    }

    static func remove(token: String, teamId: String, scope: SkillPackScope, packId: String) async throws -> [String] {
        SkillPacks.names(try await raw("POST", teamId, "\(packId)/remove", scope: scope, token: token, body: Empty()), key: "removed")
    }

    // MARK: - Transport

    private struct Empty: Encodable {}

    private struct ErrorEnvelope: Decodable {
        struct Inner: Decodable { let code: String?; let message: String? }
        let error: Inner?
    }

    private static func raw<B: Encodable>(
        _ method: String, _ teamId: String, _ path: String, scope: SkillPackScope?, token: String, body: B?
    ) async throws -> Data {
        try await StepUp.retrying(token: token) {
            try await rawOnce(method, teamId, path, scope: scope, token: token, body: body)
        }
    }

    private static func rawOnce<B: Encodable>(
        _ method: String, _ teamId: String, _ path: String, scope: SkillPackScope?, token: String, body: B?
    ) async throws -> Data {
        var url = NuphosAPI.baseURL(for: token).appending(path: "teams/\(teamId)/mexerica-skill-packs")
        if !path.isEmpty { url = url.appending(path: path) }
        if let scope { url = url.appending(queryItems: [URLQueryItem(name: "scope", value: scope.rawValue)]) }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(AgentChatAPI.clientVersion, forHTTPHeaderField: "x-atlas-client")
        request.setValue(AccountAPI.aiConsentVersion, forHTTPHeaderField: "x-nuphos-ai-consent-version")
        // Downloading a pack from its source, or reading every skill for updates, can take a while, as on Desktop.
        request.timeoutInterval = path.hasSuffix("updates") || path.hasSuffix("update") ? 180 : 120
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw NuphosAPI.Failure.invalidResponse }

        switch http.statusCode {
        case 200..<300:
            return data
        case 401:
            throw NuphosAPI.Failure.unauthorized
        case 403 where NuphosAPI.needsStepUp(data):
            throw NuphosAPI.Failure.reauthRequired
        default:
            let error = (try? JSONDecoder().decode(ErrorEnvelope.self, from: data))?.error
            if http.statusCode == 409, SkillPacks.reviewAgainCodes.contains(error?.code ?? "") { throw Failure.reviewAgain }
            if http.statusCode == 409, error?.code == SkillPacks.busyCode { throw Failure.busy }
            throw NuphosAPI.Failure.http(http.statusCode, message: error?.message)
        }
    }
}
