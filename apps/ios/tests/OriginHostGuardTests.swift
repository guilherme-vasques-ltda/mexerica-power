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
        // A load that names a rule follows a redirect only where the rule says, and a refusal keeps its reason.
        let site: @Sendable (URL) -> Bool = { $0.host == "images.example.com" }
        let ruled = OriginHostGuard.RedirectCheck(allowing: site)
        func followsRuled(_ destination: String) -> Bool {
            var followed: URLRequest?
            ruled.urlSession(OriginHostGuard.session, task: task, willPerformHTTPRedirection: response,
                             newRequest: URLRequest(url: URL(string: destination)!)) { followed = $0 }
            return followed != nil
        }
        check(followsRuled("https://images.example.com/b.png"), "a redirect the rule accepts is followed")
        check(!followsRuled("https://other.example.com/b.png"), "a redirect the rule turns down is not followed")
        check(!followsRuled("https://cdn.nuphos.ai/x.png"), "the origin is refused whatever the rule says")
        task.cancel()

        // A refused redirect keeps its reason, so the failed image offers nothing to tap.
        let image = URL(string: "https://images.example.com/a.png")!
        func redirect(_ location: String, status: Int = 302) -> URLResponse {
            HTTPURLResponse(url: image, statusCode: status, httpVersion: nil, headerFields: ["Location": location])!
        }
        check(OriginHostGuard.failure(of: redirect("https://cdn.nuphos.ai/x.png")) is OriginHostGuard.Blocked,
              "a redirect left unfollowed toward the origin fails as the policy")
        check(OriginHostGuard.failure(of: redirect("https://NUPHOS.AI./_reply-images/0123456789abcdef01234567", status: 301)) is OriginHostGuard.Blocked,
              "case and a trailing dot in the Location do not hide the origin")
        check(!(OriginHostGuard.failure(of: redirect("https://other.example.com/b.png")) is OriginHostGuard.Blocked),
              "a redirect elsewhere that still failed is not the policy")
        check(!(OriginHostGuard.failure(of: redirect("/b.png")) is OriginHostGuard.Blocked), "a relative Location stays on the image's host")
        check(OriginHostGuard.failure(of: HTTPURLResponse(url: image, statusCode: 404, httpVersion: nil, headerFields: nil)!) is URLError,
              "any other non-2xx is a server failure")
        check(OriginHostGuard.failure(of: HTTPURLResponse(url: image, statusCode: 200, httpVersion: nil, headerFields: nil)!) == nil,
              "a 2xx is no failure")

        check(OriginHostGuard.failure(of: redirect("https://other.example.com/b.png"), allowing: site) is OriginHostGuard.Blocked,
              "a redirect the rule turned down fails as the policy")
        check(!(OriginHostGuard.failure(of: redirect("https://images.example.com/b.png"), allowing: site) is OriginHostGuard.Blocked),
              "a redirect the rule accepts is no policy failure")
        let refused = OriginHostGuard.failure(of: redirect("https://nuphos.ai/x.png"))!
        check(OriginHostGuard.failureLink(for: image, error: refused) == nil, "tapping an image whose redirect was refused opens nothing")
        check(OriginHostGuard.failureLink(for: URL(string: "https://nuphos.ai/_reply-images/0123456789abcdef01234567")!,
                                          error: OriginHostGuard.Blocked(host: "nuphos.ai")) == nil,
              "tapping a refused marker opens nothing")
        check(OriginHostGuard.failureLink(for: URL(string: "https://cdn.nuphos.ai/x.png")!, error: URLError(.timedOut)) == nil,
              "an image on the origin opens nothing whatever the error")
        check(OriginHostGuard.failureLink(for: image, error: URLError(.badServerResponse)) == image,
              "an image that failed for another reason still opens its address")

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
