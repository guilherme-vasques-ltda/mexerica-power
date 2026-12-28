import Foundation
import Testing
@testable import nuphos_ios

/// Without a confirmed account a take fails before anything is sent, as when the voice provider was not reached.
@MainActor enum VoiceDictationRetryTests {
    @Test static func aFailedTakeKeepsItsRecordingUntilItIsLetGo() async throws {
        let take = VoiceDictation()
        try Data("audio".utf8).write(to: take.file)
        for _ in 0..<2 {
            await #expect(throws: Whisper.Failure.self) { try await take.finish(token: "no-account", teamId: "team") }
            #expect(take.canRetry)
            #expect(FileManager.default.fileExists(atPath: take.file.path))
        }
        take.discard()
        #expect(!FileManager.default.fileExists(atPath: take.file.path))
    }

    @Test static func aCancelledTakeDeletesItsRecording() async throws {
        let take = VoiceDictation()
        try Data("audio".utf8).write(to: take.file)
        let sending = Task { _ = try? await take.finish(token: "no-account", teamId: "team") }
        sending.cancel()
        await sending.value
        #expect(!take.canRetry)
        #expect(!FileManager.default.fileExists(atPath: take.file.path))
    }

    @Test static func aTakeNothingHoldsLeavesNoRecording() async throws {
        var take: VoiceDictation? = VoiceDictation()
        let file = try #require(take?.file)
        try Data("audio".utf8).write(to: file)
        _ = try? await take?.finish(token: "no-account", teamId: "team")
        #expect(FileManager.default.fileExists(atPath: file.path))
        take = nil
        #expect(!FileManager.default.fileExists(atPath: file.path))
    }

    @Test static func launchDeletesOnlyRecordingsLeftBehind() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        for name in ["dictation-1.m4a", "photo.jpg"] { try Data("x".utf8).write(to: directory.appendingPathComponent(name)) }
        VoiceDictation.deleteLeftovers(in: directory)
        #expect(try FileManager.default.contentsOfDirectory(atPath: directory.path) == ["photo.jpg"])
    }
}
