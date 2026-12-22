/// A call's place on the server is asked for one call at a time, so one hung up meanwhile gives its place
/// back before the next call asks for another (MEP-240).
@MainActor
final class LiveCallPlaces {
    private var last: Task<Void, Never>?

    /// The id of the place `ask` got, or nil when the call was abandoned meanwhile and nothing is kept for it.
    /// The request runs on its own task: cancelling the caller never drops the answer that names the place.
    func claim(abandoned: @escaping @MainActor () -> Bool,
               ask: @escaping @MainActor () async throws -> String?,
               giveBack: @escaping @MainActor (String) async -> Void) async throws -> String? {
        let previous = last
        let place = Task { () async throws -> String? in
            await previous?.value
            guard !abandoned(), let id = try await ask() else { return nil }
            guard abandoned() else { return id }
            await giveBack(id)
            return nil
        }
        last = Task { _ = await place.result }
        return try await place.value
    }

    /// Gives back a place the call was handed and will not use; the next call waits for it too.
    func release(_ id: String, giveBack: @escaping @MainActor (String) async -> Void) {
        let previous = last
        last = Task {
            await previous?.value
            await giveBack(id)
        }
    }
}
