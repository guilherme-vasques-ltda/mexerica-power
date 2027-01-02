import Foundation

@main @MainActor
enum DraftPhotosTests {
    static func main() async {
        ComposerDrafts.open(nil)
        await latePhotoStaysWithOriginalDraft()
        await failedPhotoCanBeRetriedOrRemoved()
        await discardCannotBeUndoneByAnImport()
        await signingOutInvalidatesOldWorkEvenAfterSigningBackIn()
        await memoryAndSlotLimits()
        consumingPhotosRequiresThePreparedSelection()
        print("Conversation photo drafts passed")
    }

    private static let jpeg = Data([1, 2, 3])

    private static func latePhotoStaysWithOriginalDraft() async {
        let store = DraftPhotos()
        let first = store.scope(identity: "account", team: "team", conversation: "first")
        let second = store.scope(identity: "account", team: "team", conversation: "second")
        let otherTeam = store.scope(identity: "account", team: "other-team", conversation: "first")
        let otherAccount = store.scope(identity: "other-account", team: "team", conversation: "first")
        ComposerDrafts.set("Look at this", team: first.team, session: first.conversation, identity: first.identity)
        let gate = Picker()
        precondition(store.importPhotos([gate.load], in: first))
        let id = store.photos(in: first)[0].id
        precondition(!store.consume([id], in: first), "Pending photo should block delivery")
        await eventually { gate.waiting }

        ComposerDrafts.set("Other conversation", team: second.team, session: second.conversation, identity: second.identity)
        gate.finish(jpeg)
        await eventually { store.photos(in: first).first?.state == .ready(jpeg) }
        precondition(store.photos(in: first).first?.id == id)
        precondition(store.photos(in: second).isEmpty && store.photos(in: otherTeam).isEmpty && store.photos(in: otherAccount).isEmpty)
        precondition(ComposerDrafts.text(team: first.team, session: first.conversation, identity: first.identity) == "Look at this")
        precondition(ComposerDrafts.text(team: second.team, session: second.conversation, identity: second.identity) == "Other conversation")
    }

    private static func failedPhotoCanBeRetriedOrRemoved() async {
        let store = DraftPhotos()
        let scope = store.scope(identity: "account", team: "team", conversation: "first")
        let gate = Picker()
        let another = Picker()
        precondition(store.importPhotos([gate.load, another.load], in: scope))
        let ids = store.photos(in: scope).map(\.id)
        await eventually { gate.waiting }
        precondition(!another.waiting, "Two originals were being read at once")
        gate.finish(nil)
        await eventually { store.photos(in: scope)[0].state == .unreadable && another.waiting }
        another.finish(jpeg)
        await eventually { store.photos(in: scope)[1].state == .ready(jpeg) }
        precondition(!store.consume(ids, in: scope), "Failed photo went missing from a submitted draft")
        store.retry(ids[0], in: scope)
        await eventually { gate.waiting }
        gate.finish(jpeg)
        await eventually { store.photos(in: scope).allSatisfy { $0.state == .ready(jpeg) } }
        precondition(store.photos(in: scope).map(\.id) == ids, "Retry inserted a duplicate photo")
        store.remove(ids[0], in: scope)
        precondition(store.consume([ids[1]], in: scope))
    }

    private static func discardCannotBeUndoneByAnImport() async {
        let store = DraftPhotos()
        let scope = store.scope(identity: "account", team: "team", conversation: "first")
        let obsolete = Picker()
        let skipped = Picker()
        let replacement = Picker()
        precondition(store.importPhotos([obsolete.load, skipped.load], in: scope))
        await eventually { obsolete.waiting }
        store.discard(scope)
        precondition(store.photos(in: scope).isEmpty)
        precondition(store.importPhotos([replacement.load], in: scope))
        obsolete.finish(jpeg)
        await eventually { replacement.waiting }
        precondition(obsolete.finishedCancelled && !skipped.waiting)
        precondition(store.photos(in: scope).map(\.state) == [.preparing])
        let replacementID = store.photos(in: scope)[0].id
        store.remove(replacementID, in: scope)
        replacement.finish(jpeg)
        await eventually { replacement.finishedCancelled }
        precondition(store.photos(in: scope).isEmpty)
    }

    private static func signingOutInvalidatesOldWorkEvenAfterSigningBackIn() async {
        let store = DraftPhotos.shared
        let old = store.scope(identity: "account", team: "team", conversation: "first")
        let gate = Picker()
        precondition(store.importPhotos([gate.load], in: old))
        await eventually { gate.waiting }

        ComposerDrafts.clear()
        let new = store.scope(identity: old.identity, team: old.team, conversation: old.conversation)
        precondition(old != new && !store.isCurrent(old))
        precondition(!store.keep(jpeg, name: "Photo", in: old), "Old camera callback made a draft after logout")
        precondition(!store.importPhotos([{ jpeg }], in: old))
        precondition(!store.consume([], in: old))
        gate.finish(jpeg)
        await eventually { gate.finishedCancelled }
        precondition(store.photos(in: old).isEmpty && store.photos(in: new).isEmpty)
        precondition(store.keep(jpeg, name: "Photo", in: new))
        ComposerDrafts.clear()
    }

    private static func memoryAndSlotLimits() async {
        let store = DraftPhotos(perConversation: 2, totalCount: 3, totalBytes: 5, photoBytes: 3)
        let a = store.scope(identity: "account", team: "team", conversation: "a")
        let b = store.scope(identity: "account", team: "team", conversation: "b")
        let c = store.scope(identity: "account", team: "team", conversation: "c")
        precondition(!store.importPhotos([{ jpeg }, { jpeg }, { jpeg }], in: a))
        precondition(store.photos(in: a).count == 2 && store.remaining(in: a) == 0)
        precondition(store.importPhotos([{ Data([1, 2, 3, 4]) }], in: b))
        precondition(store.remaining(in: c) == 0)
        await eventually { store.photos(in: b).first?.state == .tooLarge && store.photos(in: a).contains { $0.state == .tooLarge } }
        store.discard(b)
        precondition(store.remaining(in: c) == 1)
        precondition(store.keep(Data([1, 2]), name: "Photo", in: c))
        precondition(store.remaining(in: c) == 0)
        store.discard(c)
        precondition(store.remaining(in: c) == 1)
    }

    private static func consumingPhotosRequiresThePreparedSelection() {
        let store = DraftPhotos()
        let scope = store.scope(identity: "account", team: "team", conversation: "first")
        precondition(store.keep(jpeg, name: "Photo", in: scope))
        let original = store.photos(in: scope)[0].id
        precondition(store.keep(jpeg, name: "Photo", in: scope))
        let photos = store.photos(in: scope).map(\.id)
        precondition(!store.consume([original], in: scope), "An old send skipped a new photo")
        precondition(store.photos(in: scope).map(\.id) == photos)
        precondition(store.consume(photos, in: scope))
        precondition(!store.consume(photos, in: scope), "A reopened composer sent the same photos twice")
        precondition(store.keep(jpeg, name: "Photo", id: original, in: scope))
        precondition(store.keep(jpeg, name: "Photo", id: original, in: scope))
        precondition(store.photos(in: scope).map(\.id) == [original], "Taking back the same failed photo duplicated it")
    }

    private static func eventually(_ ready: () -> Bool) async {
        for _ in 0..<200 {
            if ready() { return }
            try? await Task.sleep(for: .milliseconds(5))
        }
        preconditionFailure("Photo draft transition timed out")
    }

    private final class Picker {
        private var continuation: CheckedContinuation<Data?, Never>?
        private(set) var finishedCancelled = false
        var waiting: Bool { continuation != nil }

        func load() async -> Data? {
            let result = await withCheckedContinuation { continuation = $0 }
            finishedCancelled = Task.isCancelled
            return result
        }

        func finish(_ result: Data?) {
            continuation?.resume(returning: result)
            continuation = nil
        }
    }
}
