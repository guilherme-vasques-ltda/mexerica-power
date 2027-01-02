import Foundation
import Testing
@testable import nuphos_ios

/// Unsent text across a process death: `ComposerDrafts.open` on the same folder and key is what a new process does.
@MainActor
enum KeptDraftsTests {
    private final class Vault { var key: String?; var locked = false }

    private static func store(_ folder: URL, _ vault: Vault) -> KeptDrafts {
        KeptDrafts(directory: folder,
                   readKey: { if vault.locked { throw CocoaError(.fileReadNoPermission) }; return vault.key },
                   writeKey: { vault.key = $0 }, deleteKey: { vault.key = nil })
    }

    private static func scratch(_ run: (_ folder: URL, _ vault: Vault, _ restart: () -> Void) throws -> Void) rethrows {
        let folder = FileManager.default.temporaryDirectory.appending(path: "kept-drafts-\(UUID().uuidString)")
        let vault = Vault()
        defer { ComposerDrafts.open(nil); try? FileManager.default.removeItem(at: folder) }
        let restart = { ComposerDrafts.open(store(folder, vault)) }
        restart()
        try run(folder, vault, restart)
    }

    private static func read(_ session: String = "a", team: String = "t", identity: String = "me") -> String {
        ComposerDrafts.text(team: team, session: session, identity: identity)
    }

    private static func write(_ text: String, _ session: String = "a", team: String = "t", identity: String = "me") {
        ComposerDrafts.set(text, team: team, session: session, identity: identity)
    }

    @Test static func theTextComesBackEveryTimeInItsOwnAccountAndConversation() {
        scratch { _, _, restart in
            for round in 1...20 {
                write("half written \(round)\n  ")
                restart()
                #expect(read() == "half written \(round)\n  ")
                #expect(read("b").isEmpty)
                #expect(read(team: "other").isEmpty)
                #expect(read(identity: "someone else").isEmpty)
            }
        }
    }

    @Test static func sendingOrErasingTheTextRemovesIt() {
        scratch { folder, _, restart in
            write("one")
            write("two", "b")
            write("")
            restart()
            #expect(read().isEmpty)
            #expect(read("b") == "two")
            write("   ", "b")
            #expect(!FileManager.default.fileExists(atPath: folder.appending(path: "drafts.bin").path))
        }
    }

    @Test static func signingOutLeavesNoDraftAndNoKey() {
        scratch { folder, vault, restart in
            write("private")
            ComposerDrafts.clear()
            #expect(!FileManager.default.fileExists(atPath: folder.appending(path: "drafts.bin").path))
            #expect(vault.key == nil)
            restart()
            #expect(read().isEmpty)
        }
    }

    @Test static func theFileIsSealedAndLeftOutOfBackups() throws {
        try scratch { folder, _, _ in
            write("a very secret sentence", identity: "session-token-value")
            let bytes = try Data(contentsOf: folder.appending(path: "drafts.bin"))
            for hidden in ["a very secret sentence", "session-token-value"] {
                #expect(bytes.range(of: Data(hidden.utf8)) == nil)
            }
            #expect(try folder.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true)
        }
    }

    @Test static func aLockedKeychainLosesNothing() {
        scratch { _, vault, restart in
            write("kept")
            vault.locked = true
            restart()
            #expect(read().isEmpty)
            write("typed while locked", "b")
            vault.locked = false
            restart()
            #expect(read() == "kept")
        }
    }

    @Test static func onlyTheTextComesBackAndItSaysSo() {
        scratch { _, _, restart in
            let lost = { ComposerDrafts.lostAttachments(team: "t", session: "a", identity: "me") }
            let note = { ComposerDrafts.note(attached: $0, team: "t", session: "a", identity: "me") }
            write("see the file")
            note(true)
            #expect(!lost())
            restart()
            #expect(read() == "see the file")
            #expect(lost())
            write("see the file again")
            restart()
            #expect(lost(), "still unsaid after another close")
            note(true)
            #expect(!lost(), "the files are back")
            note(false)
            restart()
            #expect(!lost())
        }
    }

    /// The app's own Keychain item and folder, as a launch opens them.
    @Test static func theDeviceKeychainOpensWhatAnEarlierProcessWrote() {
        defer { ComposerDrafts.forgetAll(); ComposerDrafts.open(nil) }
        ComposerDrafts.open(.device())
        write("across launches")
        ComposerDrafts.open(.device())
        #expect(read() == "across launches")
        ComposerDrafts.forgetAll()
        #expect(Keychain.read("composer-drafts-key-v1") == nil)
    }
}
