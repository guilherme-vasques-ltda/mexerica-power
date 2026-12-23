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

    @Test static func aDamagedFileIsNotAnEmptyList() throws {
        let store = PlaceStore(folder: FileManager.default.temporaryDirectory.appending(path: "places-\(UUID().uuidString)"))
        defer { try? FileManager.default.removeItem(at: store.folder) }
        try store.save(PlaceBook(), "ana")
        let file = try #require(FileManager.default.contentsOfDirectory(at: store.folder, includingPropertiesForKeys: nil).first)
        try Data("{".utf8).write(to: file)
        #expect(throws: (any Error).self) { try store.load("ana") }
    }
}
