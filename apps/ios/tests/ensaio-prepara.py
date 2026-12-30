import sys,pathlib
r=pathlib.Path(sys.argv[1]); p=r/'apps/ios/nuphos-ios/Services/AuthSession.swift'; s=p.read_text()
a="        try? savedAccounts.reload()\n        #if DEBUG\n"; assert s.count(a)==1
s=s.replace(a,"""        try? savedAccounts.reload()
        Ensaio.start()
        if let t = ProcessInfo.processInfo.environment["ENSAIO_TOKEN"], !savedAccounts.hasRegistry { try? Keychain.write(t, for: Self.tokenKey) }
        if let id = ProcessInfo.processInfo.environment["ENSAIO_DESTINO"] {
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(9))
                PushNotifications.shared.pendingTarget = PushTarget(teamId: "64b5f1c2e4b0a1d2c3e4f5a6", sessionId: id)
            }
        }
        #if DEBUG
""")
s+="""
nonisolated enum Ensaio {
    static func start() {
        guard let out = ProcessInfo.processInfo.environment["ENSAIO_OUT"] else { return }
        let me = pthread_self()
        let top = UInt(bitPattern: pthread_get_stackaddr_np(me)), size = Int(pthread_get_stacksize_np(me)), page = Int(getpagesize())
        Thread.detachNewThread {
            while true {
                var seen = [CChar](repeating: 0, count: size / page + 1)
                let ok = mincore(UnsafeRawPointer(bitPattern: top - UInt(size)), size, &seen)
                let first = seen.firstIndex { UInt8(bitPattern: $0) & 0x21 != 0 } ?? size / page
                try? "tamanho=\\(size / 1024)K usada=\\((size - first * page) / 1024)K mincore=\\(ok)".write(toFile: out, atomically: true, encoding: .utf8)
                usleep(150_000)
            }
        }
    }
}
"""
p.write_text(s)
