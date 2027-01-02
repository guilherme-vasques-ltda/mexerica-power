// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import CryptoKit
import Foundation

/// Unsent composer text per account and conversation, kept on this device through a process death
/// (KeptDrafts) and dropped on send, on erasing the text and on sign-out.
@MainActor
enum ComposerDrafts {
    private struct Key: Hashable { let identity: String; let team: String; let session: String }
    private struct Draft: Equatable { var text: String; var attached = false; var lost = false }

    private static var kept: KeptDrafts? = .device()
    private static var loaded: [Key: Draft]?
    /// False after a read that failed, so a locked device never overwrites what it could not read.
    private static var writable = true

    /// Starts over from `store`, as a new process does. Nil keeps drafts in memory only.
    static func open(_ store: KeptDrafts?) {
        kept = store
        loaded = nil
    }

    private static var drafts: [Key: Draft] {
        if let loaded { return loaded }
        let entries = kept.map { $0.load() } ?? []
        writable = entries != nil
        guard let entries else { return [:] }
        var restored: [Key: Draft] = [:]
        for entry in entries {
            restored[Key(identity: entry.identity, team: entry.team, session: entry.session)] =
                Draft(text: entry.text, lost: entry.lost || entry.attached)
        }
        loaded = restored
        return restored
    }

    private static func update(_ key: Key, _ change: (inout Draft?) -> Void) {
        var next = drafts
        let old = next[key]
        change(&next[key])
        guard next[key] != old else { return }
        loaded = next
        guard writable else { return }
        kept?.save(next.map {
            KeptDrafts.Entry(identity: $0.key.identity, team: $0.key.team, session: $0.key.session,
                             text: $0.value.text, attached: $0.value.attached, lost: $0.value.lost)
        })
    }

    private static func key(_ team: String, _ session: String, _ identity: String) -> Key {
        let hash = SHA256.hash(data: Data(identity.utf8)).map { String(format: "%02x", $0) }.joined()
        return Key(identity: hash, team: team, session: session)
    }

    static func text(team: String, session: String, identity: String = "") -> String {
        drafts[key(team, session, identity)]?.text ?? ""
    }

    static func set(_ text: String, team: String, session: String, identity: String = "") {
        update(key(team, session, identity)) { draft in
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                draft = nil
            } else {
                draft = draft ?? Draft(text: text)
                draft?.text = text
            }
        }
    }

    /// Whether the composer holds files beside its text, which only this process keeps.
    static func note(attached: Bool, team: String, session: String, identity: String) {
        update(key(team, session, identity)) { draft in
            draft?.attached = attached
            if attached { draft?.lost = false }
        }
    }

    /// The text came back after the app closed, and the files that were beside it did not.
    static func lostAttachments(team: String, session: String, identity: String) -> Bool {
        drafts[key(team, session, identity)]?.lost ?? false
    }

    /// The composer text to show after the selected team changes. Text typed
    /// before any team resolved belongs to the first team, not to nobody.
    static func switchTeam(visible: String, session: String, from old: String, to new: String, identity: String = "") -> String {
        guard old.isEmpty, !visible.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return text(team: new, session: session, identity: identity)
        }
        set("", team: old, session: session, identity: identity)
        set(visible, team: new, session: session, identity: identity)
        return visible
    }

    /// Drops every kept text, in memory and on the device.
    static func forgetAll() {
        loaded = [:]
        writable = true
        kept?.erase()
    }

    static func clear() {
        forgetAll()
        DraftPhotos.shared.clear()
    }
}
