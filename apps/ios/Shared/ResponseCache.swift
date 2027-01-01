// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

/// What the server answers stays in memory: the system's own response cache would keep it on disk.
enum ResponseCache {
    /// Before the first request, in the app and in each extension that makes one.
    static func memoryOnly() {
        eraseDisk()
        URLCache.shared = URLCache(memoryCapacity: 16 << 20, diskCapacity: 0)
    }

    static func clear() { URLCache.shared.removeAllCachedResponses() }

    /// What earlier versions left on disk.
    static func eraseDisk(in caches: URL = .cachesDirectory, bundle: String? = Bundle.main.bundleIdentifier) {
        guard let bundle else { return }
        for name in ["Cache.db", "Cache.db-shm", "Cache.db-wal", "fsCachedData"] {
            try? FileManager.default.removeItem(at: caches.appending(path: bundle).appending(path: name))
        }
    }
}
