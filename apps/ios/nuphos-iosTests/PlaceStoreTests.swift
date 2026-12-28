import Foundation
import Testing
@testable import nuphos_ios

enum PlaceStoreTests {
    @Test static func eachAccountHasItsOwnFileOutsideBackups() throws {
        let store = PlaceStore(folder: FileManager.default.temporaryDirectory.appending(path: "places-\(UUID().uuidString)"))
        defer { try? FileManager.default.removeItem(at: store.folder) }
        #expect(try store.load("ana") == PlaceBook())
        var book = PlaceBook()
        book.save(SavedPlace(id: "a", name: "Office", latitude: 1, longitude: 2))
        try store.save(book, "ana")
        #expect(try store.load("ana") == book)
        #expect(try store.load("bia") == PlaceBook())
        #expect(try store.folder.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true)
        // Neither the account nor the place is readable in a file's name.
        let names = try FileManager.default.contentsOfDirectory(atPath: store.folder.path)
        #expect(names.count == 1 && !names[0].contains("ana"))
        store.erase("ana")
        #expect(try store.load("ana") == PlaceBook())
    }

    @Test static func placesOfAnAccountNobodyIsSignedInToGoAfter30Days() throws {
        let store = PlaceStore(folder: FileManager.default.temporaryDirectory.appending(path: "places-\(UUID().uuidString)"))
        defer { try? FileManager.default.removeItem(at: store.folder) }
        var book = PlaceBook()
        book.save(SavedPlace(id: "a", name: "Office", latitude: 1, longitude: 2))
        try store.save(book, "ana")
        try store.save(book, "bia")
        let start = Date.now
        func launch(_ days: Double, signedIn: [String] = ["bia"]) {
            store.eraseUnclaimed(signedIn: signedIn, now: start.addingTimeInterval(days * 24 * 60 * 60))
        }
        func files() throws -> Int { try FileManager.default.contentsOfDirectory(atPath: store.folder.path).count }

        launch(0)
        launch(29)
        #expect(try files() == 3, "A session that ended keeps its places for the next sign-in")
        launch(29.5, signedIn: ["ana", "bia"])
        launch(31)
        launch(60)
        #expect(try store.load("ana") == book, "Signing in again starts the time over")
        launch(61)
        launch(90)
        #expect(try files() == 3, "Opening the account starts it over too")
        launch(91)
        #expect(try files() == 1, "Nothing of that account is left, not even the mark")
        #expect(try store.load("ana") == PlaceBook())
        launch(400)
        #expect(try store.load("bia") == book, "An account signed in here keeps its places, however long")
    }

    @Test static func aDamagedFileIsNotAnEmptyList() throws {
        let store = PlaceStore(folder: FileManager.default.temporaryDirectory.appending(path: "places-\(UUID().uuidString)"))
        defer { try? FileManager.default.removeItem(at: store.folder) }
        try store.save(PlaceBook(), "ana")
        let file = try #require(FileManager.default.contentsOfDirectory(at: store.folder, includingPropertiesForKeys: nil).first)
        try Data("{".utf8).write(to: file)
        #expect(throws: (any Error).self) { try store.load("ana") }
    }
}
