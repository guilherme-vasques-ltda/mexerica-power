// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

enum LegalDocId: String, Codable, CaseIterable, Identifiable, Sendable {
    case terms
    case privacy

    var id: String { rawValue }

    var fallbackURL: URL {
        switch self {
        case .terms: URL(string: "https://www.mexerica.app/terms")!
        case .privacy: URL(string: "https://www.mexerica.app/privacy")!
        }
    }
}

struct LegalDocStatus: Decodable, Equatable, Sendable {
    let requiredVersion: String
    let version: String?
    let accepted: Bool
    let acceptedAt: String?
    let updatedAt: String?
}

struct LegalConsentStatus: Decodable, Equatable, Sendable {
    let version: String
    let terms: LegalDocStatus
    let privacy: LegalDocStatus
    let allAccepted: Bool
}

struct LegalDocumentSection: Decodable, Equatable, Sendable {
    let heading: String?
    let paragraphs: [String]
}

struct LegalDocumentPayload: Decodable, Equatable, Sendable {
    let doc: LegalDocId
    let version: String
    let url: String
    let title: String
    let updatedLabel: String?
    let sections: [LegalDocumentSection]
    let unavailable: Bool?
}

enum LegalConsentAPI {
    static let version = "2026-12-19"

    /// Returns `nil` when talking to an older server without `/auth/legal-consent`.
    static func read(token: String) async throws -> LegalConsentStatus? {
        do {
            return try await AccountAPI.request("legal-consent", token: token)
        } catch NuphosAPI.Failure.http(404, message: _, serverCode: _) {
            return nil
        }
    }

    static func save(
        token: String,
        termsVersion: String,
        termsAccepted: Bool,
        privacyVersion: String,
        privacyAccepted: Bool
    ) async throws -> LegalConsentStatus {
        let body: [String: Any] = [
            "terms": ["version": termsVersion, "accepted": termsAccepted],
            "privacy": ["version": privacyVersion, "accepted": privacyAccepted],
        ]
        return try await AccountAPI.request("legal-consent", method: "PUT", token: token, body: body)
    }

    static func document(_ doc: LegalDocId, token: String) async throws -> LegalDocumentPayload {
        try await AccountAPI.request("legal-consent/document/\(doc.rawValue)", token: token)
    }
}
