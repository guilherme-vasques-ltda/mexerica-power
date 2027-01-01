import SwiftUI
import Testing
@testable import nuphos_ios

/// The Vault's list by category (Account → Settings → Vault). `NUPHOS_SHOTS` also saves it as a picture.
@MainActor
struct VaultListTests {
    private func entry(_ id: String, _ type: String?, _ title: String?) -> VaultLine {
        VaultLine(EntryClient.Summary(id: id, revision: 1, updatedAt: "2026-12-31T00:00:00Z", deviceIds: ["d"], rekey: false, type: type, title: title))
    }

    private var lines: [VaultLine] {
        [entry("1", "site", "Bank"), entry("2", "login", "Router"), entry("3", "api_key", "AI service"),
         VaultLine(VaultAPI.Summary(name: "deploy-token", updatedAt: "2026-12-31T00:00:00Z", deviceIds: ["d"])),
         entry("4", "document", "Articles of association"), entry("5", "note", "Código do alarme"), entry("6", nil, nil)]
    }

    @Test func everyTypeHasOneCategory() {
        #expect(VaultCategory.allCases.flatMap(\.types).sorted() == EntrySchema.types.sorted())
    }

    @Test func aNamedItemIsAnAccessKey() {
        #expect(VaultLine.shown(lines, search: "", category: .keys).map(\.title) == ["AI service", "deploy-token"])
    }

    @Test func searchIgnoresAccentsAndWhatCannotBeOpened() {
        #expect(VaultLine.shown(lines, search: " codigo ", category: nil).map(\.id) == ["5"])
        #expect(VaultLine.shown(lines, search: "available", category: nil).isEmpty)
        #expect(VaultLine.shown(lines, search: "", category: nil).count == lines.count)
    }

    @Test(arguments: [ColorScheme.light, .dark])
    func theListDraws(_ scheme: ColorScheme) async throws {
        let page = NavigationStack {
            List {
                VaultListSections(lines: lines, onDelete: { _ in }) { Text($0.title) }
                VaultSecurityRow(open: false, waiting: false) {}
            }
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle("Vault")
            .navigationBarTitleDisplayMode(.inline)
        }
        let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 402, height: 1000)
        window.overrideUserInterfaceStyle = scheme == .dark ? .dark : .light
        window.rootViewController = UIHostingController(rootView: page)
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(1))
        let picture = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) }
        #expect(picture.size.height == 1000)
        if let folder = ProcessInfo.processInfo.environment["NUPHOS_SHOTS"] {
            try picture.pngData()?.write(to: URL(filePath: folder).appending(path: "vault-\(scheme == .dark ? "dark" : "light").png"))
        }
    }
}
