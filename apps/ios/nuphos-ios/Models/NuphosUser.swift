// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// The user record `GET /auth/me` returns. Mirrors `NuphosUser` in the
/// landing page (`src/utils/api.ts`); unknown fields are ignored so a
/// backend addition never breaks decoding.
struct NuphosUser: Codable, Identifiable, Equatable, Hashable, Sendable {
    struct Review: Codable, Equatable, Hashable, Sendable {
        let status: String
        let reason: String?
    }

    static func validDisplayName(_ name: String) -> Bool {
        (1...100).contains(name.trimmingCharacters(in: .whitespacesAndNewlines).utf16.count)
    }

    static func validUsername(_ username: String) -> Bool {
        let value = username.trimmingCharacters(in: .whitespacesAndNewlines)
        return value.range(of: #"^[a-zA-Z0-9_-]{1,40}$"#, options: .regularExpression) != nil
    }

    let id: String
    let email: String
    let name: String
    let username: String
    let avatarURL: String
    /// The account's saved language (MEP-402); older backends omit it.
    let language: String
    var review: Review? = nil
    var reviewsProfilePhotos: Bool? = nil
    /// A removed person (MEP-1272): the app's label and a neutral face.
    var removed = false

    init(id: String, email: String, name: String, username: String, avatarURL: String, language: String = "", removed: Bool = false) {
        self.id = id
        self.email = email
        self.name = name
        self.username = username
        self.avatarURL = avatarURL
        self.language = language
        self.removed = removed
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        email = try c.decodeIfPresent(String.self, forKey: .email) ?? ""
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
        username = try c.decodeIfPresent(String.self, forKey: .username) ?? ""
        avatarURL = try c.decodeIfPresent(String.self, forKey: .avatarURL) ?? ""
        language = try c.decodeIfPresent(String.self, forKey: .language) ?? ""
        review = try? c.decodeIfPresent(Review.self, forKey: .review)
        reviewsProfilePhotos = try? c.decodeIfPresent(Bool.self, forKey: .reviewsProfilePhotos)
    }

    /// What to call the user when a name is missing — same fallback order
    /// as the web profile menu.
    var displayName: String {
        if removed { return String(localized: "Removed person") }
        if !name.isEmpty { return name }
        if !username.isEmpty { return username }
        return email
    }

    var avatar: URL? {
        guard !removed, !avatarURL.isEmpty else { return nil }
        return URL(string: avatarURL)
    }

    /// Ported from the desktop `Avatar` component: first letters of the
    /// first and last words, or the first two letters of a single word.
    var initials: String {
        let parts = displayName.split(whereSeparator: { $0.isWhitespace })
        guard let first = parts.first, !first.isEmpty else { return "?" }
        if parts.count == 1 { return String(first.prefix(2)).uppercased() }
        return (String(first.prefix(1)) + String(parts[parts.count - 1].prefix(1))).uppercased()
    }

    static let preview = NuphosUser(
        id: "507f1f77bcf86cd799439011",
        email: "bruce@example.com",
        name: "Bruce Wayne",
        username: "bruce",
        avatarURL: ""
    )
}
