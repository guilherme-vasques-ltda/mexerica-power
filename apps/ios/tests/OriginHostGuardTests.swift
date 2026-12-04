import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

@main
enum OriginHostGuardTests {
    static func main() async {
        check(OriginHostGuard.blocks("nuphos.ai" as String?), "the origin's host is blocked")
        check(OriginHostGuard.blocks("NUPHOS.AI." as String?), "case and a trailing dot do not slip through")
        check(OriginHostGuard.blocks("cdn.nuphos.ai" as String?), "subdomains are blocked")
        check(!OriginHostGuard.blocks("web.mexerica.app" as String?), "our hosts load")
        check(!OriginHostGuard.blocks("notnuphos.ai" as String?), "a look-alike host is not blocked")
        check(!OriginHostGuard.blocks("nuphos.ai.example.com" as String?), "a host that only starts with the name is not blocked")

        // The marker fails before any request exists.
        do {
            _ = try await OriginHostGuard.data(from: URL(string: "https://nuphos.ai/_reply-images/0123456789abcdef01234567")!)
            check(false, "the reply-image marker is never fetched")
        } catch {
            check(error is OriginHostGuard.Blocked, "the marker is refused by the guard, got \(error)")
        }

        // A redirect toward the origin is not followed; one between allowed hosts is.
        let task = URLSession(configuration: .ephemeral).dataTask(with: URL(string: "https://images.example.com/a.png")!)
        let response = HTTPURLResponse(url: URL(string: "https://images.example.com/a.png")!, statusCode: 302, httpVersion: nil, headerFields: nil)!
        func follows(_ destination: String) -> Bool {
            var followed: URLRequest?
            OriginHostGuard.redirectCheck.urlSession(OriginHostGuard.session, task: task, willPerformHTTPRedirection: response,
                                                     newRequest: URLRequest(url: URL(string: destination)!)) { followed = $0 }
            return followed != nil
        }
        check(!follows("https://cdn.nuphos.ai/x.png"), "a redirect to the origin is refused")
        check(!follows("https://nuphos.ai/_reply-images/0123456789abcdef01234567"), "a redirect to the marker is refused")
        check(follows("https://other.example.com/b.png"), "a redirect between allowed hosts is followed")
        task.cancel()

        // Players get only local files: a remote video is copied through the guard first.
        let file = URL(fileURLWithPath: "/tmp/clip.mp4")
        check((try? await OriginHostGuard.localFile(from: file)) == file, "a local file plays as is")
        do {
            _ = try await OriginHostGuard.localFile(from: URL(string: "https://cdn.nuphos.ai/clip.mp4")!)
            check(false, "a video on the origin is never fetched")
        } catch {
            check(error is OriginHostGuard.Blocked, "a video on the origin is refused by the guard, got \(error)")
        }

        print("OriginHostGuardTests: ok")
    }
}
