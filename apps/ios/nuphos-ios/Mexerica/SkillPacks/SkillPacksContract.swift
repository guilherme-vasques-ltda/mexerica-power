import Foundation

/// Skill packs (MEP-172): curated skill repositories the server downloads from their official source.
/// The server announces them on `/capabilities`; an older server answers 404 and the app shows nothing.
enum SkillPackScope: String, CaseIterable, Sendable {
    case team
    case personal
}

struct SkillPackInstall: Equatable, Sendable {
    let name: String
    let path: String
    let commitSha: String
    let installedAt: String
}

struct SkillPack: Identifiable, Equatable, Sendable {
    let id: String
    let repo: String
    let title: String
    let publisher: String
    let descriptions: [String: String]
    let homepage: String?
    let license: String
    let installed: [SkillPackInstall]
    /// Installed skills with a newer version at the source, as the server last checked.
    let updateNames: [String]
    /// False when this person may not delete these skills; an older server leaves it out, which means true.
    let canRemove: Bool

    /// The description in the app's language, English otherwise.
    func description(locale: String) -> String {
        (locale.hasPrefix("pt") ? descriptions["pt-BR"] : nil) ?? descriptions["en"] ?? ""
    }

    /// How many installed skills have an update waiting.
    var pendingUpdates: Int { updateNames.count }

    /// The version a person sees: the short commit of the newest install.
    var installedVersion: String? {
        installed.max { $0.installedAt < $1.installedAt }.map { String($0.commitSha.prefix(7)) }
    }
}

struct SkillPackCandidate: Identifiable, Equatable, Sendable {
    var id: String { name }
    let name: String
    let description: String?
    let path: String
    let fileCount: Int
    let totalBytes: Int
    let skipped: [String]
    let problem: String?
    let executables: [String]
}

struct SkillPackPreview: Equatable, Sendable {
    let pack: SkillPack
    let commitSha: String
    /// The review this preview stands for; the install must name it. An older server sends none.
    let reviewId: String?
    let licenseSpdx: String
    /// The license file at this commit, as the server read it; shown when it no longer matches.
    let licenseText: String?
    let licenseMatches: Bool
    let skills: [SkillPackCandidate]
    let truncated: Bool

    /// Skills that can be installed and are not in progress, picked by default.
    var defaultSelection: Set<String> {
        Set(skills.filter { $0.problem == nil && SkillPacks.category($0.path) != "in-progress" }
            .prefix(SkillPacks.maxNames).map(\.name))
    }
}

struct SkillPackUpdate: Identifiable, Equatable, Sendable {
    enum Status: String, Sendable { case upToDate = "up_to_date", updateAvailable = "update_available", sourceMissing = "source_missing" }
    var id: String { name }
    let name: String
    let path: String
    let installedCommit: String
    let latestCommit: String?
    let status: Status
    let edited: Bool
    let added: [String]
    let changed: [String]
    let removed: [String]
    let problem: String?
    let executables: [String]

    /// Only an update the server can apply now is offered. A skill edited here is local content: the pack never replaces it.
    var updatable: Bool { status == .updateAvailable && problem == nil && !edited && !(latestCommit ?? "").isEmpty }
}

/// What `POST /:id/updates` found, and the review an update must name.
struct SkillPackUpdateCheck: Equatable, Sendable {
    let updates: [SkillPackUpdate]
    let reviewId: String?

    /// Every installed skill is at the pack's version; one held back by an edit, a problem or a missing source is not.
    var allUpToDate: Bool { updates.allSatisfy { $0.status == .upToDate } }
}

/// Reads of the pack list: only the newest one, for the scope on screen, may land.
struct SkillPackReads: Equatable, Sendable {
    struct Read: Equatable, Sendable {
        let scope: SkillPackScope
        let generation: Int
    }

    private(set) var generation = 0

    mutating func begin(_ scope: SkillPackScope) -> Read {
        generation += 1
        return Read(scope: scope, generation: generation)
    }

    func isCurrent(_ read: Read, scope: SkillPackScope) -> Bool { read.generation == generation && read.scope == scope }
}

/// The body of `POST /:id/install`.
struct SkillPackInstallRequest: Encodable, Equatable {
    let commitSha: String
    let names: [String]
    let reviewId: String?
}

/// The body of `POST /:id/update`.
struct SkillPackUpdateRequest: Encodable, Equatable {
    let names: [String]
    let overwriteEdited: [String]
    let commits: [String: String]
    let reviewId: String?
}

enum SkillPacks {
    /// Skills one install or update may name, as the server allows.
    static let maxNames = 50

    /// Whether the person may act on packs in a scope: a team viewer only reads, whatever an older server says about removing.
    static func canManage(_ scope: SkillPackScope, canEditTeam: Bool) -> Bool { scope == .personal || canEditTeam }

    /// Conflicts that mean the review is stale or a chosen skill can no longer be written: the app reviews the pack again.
    static let reviewAgainCodes: Set<String> = ["skill_pack_unknown_commit", "skill_pack_review_required", "skill_not_installable"]
    /// Another change to these skills is under way: the app goes back to the list and the person tries again later.
    static let busyCode = "skill_pack_busy"

    /// Only a server that announces packs turns them on: a missing key, an old server or anything unreadable leaves them off.
    static func capabilities(_ data: Data) -> Bool {
        (object(data)?["skillPacks"] as? NSNumber).map { $0 == 1 && !isBool($0) } ?? false
    }

    /// Packs from the server, dropping any entry this app cannot read.
    static func packs(_ data: Data) -> [SkillPack] {
        (object(data)?["packs"] as? [Any] ?? []).compactMap { pack($0 as? [String: Any]) }
    }

    static func preview(_ data: Data) -> SkillPackPreview? {
        guard let json = object(data), let commit = json["commitSha"] as? String,
              let licenseJSON = json["license"] as? [String: Any], let spdx = licenseJSON["spdx"] as? String
        else { return nil }
        var base = json
        base["installed"] = base["installed"] ?? [Any]()
        base["license"] = spdx
        guard let pack = pack(base) else { return nil }
        let skills = (json["skills"] as? [Any] ?? []).compactMap { value -> SkillPackCandidate? in
            guard let skill = value as? [String: Any], let name = skill["name"] as? String else { return nil }
            return SkillPackCandidate(
                name: name, description: skill["description"] as? String, path: skill["path"] as? String ?? name,
                fileCount: skill["fileCount"] as? Int ?? 0, totalBytes: skill["totalBytes"] as? Int ?? 0,
                skipped: strings(skill["skipped"]), problem: problem(skill["problem"]),
                executables: strings(skill["executables"]))
        }
        return SkillPackPreview(pack: pack, commitSha: commit, reviewId: json["reviewId"] as? String, licenseSpdx: spdx,
                                licenseText: licenseJSON["text"] as? String,
                                licenseMatches: licenseJSON["matches"] as? Bool ?? true,
                                skills: skills, truncated: json["truncated"] as? Bool ?? false)
    }

    static func updates(_ data: Data) -> SkillPackUpdateCheck {
        let json = object(data)
        let updates = (json?["updates"] as? [Any] ?? []).compactMap { value -> SkillPackUpdate? in
            guard let update = value as? [String: Any], let name = update["name"] as? String,
                  let status = (update["status"] as? String).flatMap(SkillPackUpdate.Status.init(rawValue:))
            else { return nil }
            let changes = update["changes"] as? [String: Any] ?? [:]
            return SkillPackUpdate(
                name: name, path: update["path"] as? String ?? name,
                installedCommit: update["installedCommit"] as? String ?? "",
                latestCommit: update["latestCommit"] as? String, status: status,
                edited: update["edited"] as? Bool ?? false,
                added: strings(changes["added"]), changed: strings(changes["changed"]), removed: strings(changes["removed"]),
                problem: problem(update["problem"]), executables: strings(update["executables"]))
        }
        return SkillPackUpdateCheck(updates: updates, reviewId: json?["reviewId"] as? String)
    }

    /// What the person chose to install from this preview, under the review it stands for.
    static func installRequest(_ preview: SkillPackPreview, selected: Set<String>) -> SkillPackInstallRequest? {
        let names = preview.skills.filter { $0.problem == nil && selected.contains($0.name) }.prefix(maxNames).map(\.name)
        guard !names.isEmpty else { return nil }
        return SkillPackInstallRequest(commitSha: preview.commitSha, names: names, reviewId: preview.reviewId)
    }

    /// The names in `{ installed | updated | removed: [...] }`, whether the entries are names or skills.
    static func names(_ data: Data, key: String) -> [String] {
        (object(data)?[key] as? [Any] ?? []).compactMap { ($0 as? String) ?? (($0 as? [String: Any])?["name"] as? String) }
    }

    /// A switch turned on or off, never past the most one request can name.
    static func toggled(_ selected: Set<String>, _ name: String, on: Bool) -> Set<String> {
        guard on else { return selected.subtracting([name]) }
        return selected.count < maxNames || selected.contains(name) ? selected.union([name]) : selected
    }

    /// What the person chose to update: only updates the server can apply, never over an edit.
    static func updateRequest(_ check: SkillPackUpdateCheck, selected: Set<String>) -> SkillPackUpdateRequest? {
        let chosen = check.updates.filter { $0.updatable && selected.contains($0.name) }.prefix(maxNames)
        guard !chosen.isEmpty else { return nil }
        return SkillPackUpdateRequest(
            names: chosen.map(\.name),
            overwriteEdited: [],
            commits: Dictionary(chosen.map { ($0.name, $0.latestCommit ?? "") }, uniquingKeysWith: { first, _ in first }),
            reviewId: check.reviewId)
    }

    /// The folder a skill sits in inside the pack, e.g. "engineering" or "in-progress".
    static func category(_ path: String) -> String? {
        let parts = path.split(separator: "/")
        return parts.count >= 2 ? String(parts[parts.count - 2]) : nil
    }

    private static func pack(_ json: [String: Any]?) -> SkillPack? {
        guard let json, let id = json["id"] as? String, let repo = json["repo"] as? String,
              let title = json["title"] as? String, let installed = json["installed"] as? [Any]
        else { return nil }
        let update = json["update"] as? [String: Any]
        return SkillPack(
            id: id, repo: repo, title: title, publisher: json["publisher"] as? String ?? "",
            descriptions: (json["description"] as? [String: Any] ?? [:]).compactMapValues { $0 as? String },
            homepage: json["homepage"] as? String,
            license: (json["license"] as? String) ?? ((json["license"] as? [String: Any])?["spdx"] as? String) ?? "",
            installed: installed.compactMap { value in
                guard let entry = value as? [String: Any], let name = entry["name"] as? String else { return nil }
                return SkillPackInstall(name: name, path: entry["path"] as? String ?? name,
                                        commitSha: entry["commitSha"] as? String ?? "",
                                        installedAt: entry["installedAt"] as? String ?? "")
            },
            updateNames: strings(update?["names"]),
            canRemove: json["canRemove"] as? Bool ?? true)
    }

    private static func object(_ data: Data) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    private static func strings(_ value: Any?) -> [String] { (value as? [Any] ?? []).compactMap { $0 as? String } }

    /// The code of `{ code, message }`, which the app words in its own language; a bare string is read as a code too.
    private static func problem(_ value: Any?) -> String? {
        guard let value, !(value is NSNull) else { return nil }
        if let text = value as? String { return text }
        guard let object = value as? [String: Any] else { return "" }
        return object["code"] as? String ?? ""
    }

    private static func isBool(_ number: NSNumber) -> Bool { CFGetTypeID(number) == CFBooleanGetTypeID() }
}
