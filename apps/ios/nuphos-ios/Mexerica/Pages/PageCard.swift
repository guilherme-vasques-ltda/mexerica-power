import SwiftUI

extension BotPage {
    /// The page the call `toolCallId` made; nil for anything else, and for an earlier version of it.
    init?(_ toolCallId: String, in messages: [ChatMessage], teamId: String) {
        let calls = messages.flatMap(\.parts).compactMap { part -> ChatPart.ToolPart? in
            guard case .tool(let tool) = part, tool.toolName == "render_artifact", tool.state != .outputError else { return nil }
            return tool
        }
        guard let call = calls.first(where: { $0.toolCallId == toolCallId }), let input = call.input,
              let artifactId = input["artifactId"]?.stringValue,
              calls.last(where: { $0.input?["artifactId"]?.stringValue == artifactId })?.toolCallId == toolCallId,
              input["kind"]?.stringValue == "html", let content = input["content"]?.stringValue,
              let botId = ActAloneContract.payload(of: call.output)?["drive"]?["botId"]?.stringValue else { return nil }
        self.init(teamId: teamId, botId: botId, artifactId: artifactId, content: content)
    }
}

/// One Bot's page on its card: what is online of it, and what the person is doing with it. The screen shows
/// `sheet`, because a row of the transcript can go away under it.
@MainActor @Observable final class PageCardModel: Identifiable {
    enum Sheet { case confirm(ReadyPage), share }

    let api: PagesAPI
    let page: BotPage
    private(set) var version: Int?
    private(set) var publication: Publication?
    private(set) var busy = false
    var sheet: Sheet?
    var problem: PageProblem?

    init(api: PagesAPI, page: BotPage) {
        self.api = api
        self.page = page
    }

    /// The version online is not the one on the card, so there is something to publish.
    var publishes: Bool {
        guard let version, let publication else { return false }
        return publication.page?.shows != version
    }

    /// The card stays as it was when this fails: a server or a computer that is off offers nothing new.
    func load() async {
        guard let found = try? await api.driveVersion(page), let online = try? await api.publication(page) else { return }
        version = found
        publication = online
    }

    /// Checks the page and asks the person; nothing goes online here.
    func prepare() async {
        await run(Self.publishFailed) {
            guard let version = self.version else { return }
            let check = try await self.api.check(self.page, version: version)
            if check.tooLarge {
                self.problem = PageProblem(title: String(localized: "This page is too large to publish"))
            } else {
                self.sheet = .confirm(ReadyPage(version: version, missing: check.missing, replaces: self.publication?.page))
            }
        }
    }

    func publish(_ ready: ReadyPage) async {
        await change(Self.publishFailed) {
            do {
                try await self.api.publish(self.page, ready)
                self.sheet = nil
            } catch let error as BotStorageAPI.Failed where error.code == "pages_conflict" || error.code == "pages_idempotency_conflict" {
                // What was confirmed is no longer what would go online: the person looks again.
                self.sheet = nil
                throw error
            }
        }
    }

    func share(_ online: OnlinePage, with visibility: PageVisibility) async {
        await change(String(localized: "Could not change who can open the page")) { try await self.api.share(online, with: visibility) }
    }

    func open(_ online: OnlinePage, with openURL: OpenURLAction) async {
        let failed = String(localized: "Could not open in browser")
        await run(failed) {
            openURL(try await self.api.link(online)) { accepted in
                if !accepted { self.problem = PageProblem(title: failed) }
            }
        }
    }

    private static var publishFailed: String { String(localized: "Could not publish the page") }

    private func change(_ failed: String, _ action: () async throws -> Void) async {
        await run(failed) {
            let result: Result<Void, Error>
            do { result = .success(try await action()) } catch { result = .failure(error) }
            await self.load()
            try result.get()
        }
    }

    private func run(_ failed: String, _ action: () async throws -> Void) async {
        guard !busy else { return }
        busy = true
        problem = nil
        do { try await action() } catch { problem = PageProblem(failed, error) }
        busy = false
    }
}

/// The server's answer for the signed-in account, asked once for all the cards of a chat.
@MainActor private enum CardPages {
    private static var publishing: String?

    static func offered(_ api: PagesAPI) async -> Bool {
        if publishing == api.token { return true }
        guard await BotStorageAPI.capabilities(token: api.token, base: api.base, consentVersion: api.consentVersion).pagesPublish else { return false }
        publishing = api.token
        return true
    }
}

/// Publish, update and share on the card of `page`, only where the server can build its file and the Drive has it.
struct PageOnCard: View {
    let page: BotPage
    let onSheet: (PageCardModel) -> Void
    @Environment(AuthSession.self) private var session: AuthSession?
    @State private var model: PageCardModel?

    var body: some View {
        // Always there, even empty: the question to the server starts from it.
        VStack(spacing: 0) {
            if let model, let publication = model.publication { actions(model, publication.page) }
        }
        .task(id: session?.aiConsentAccepted == true ? session?.token : nil) {
            guard let session, let token = session.token, session.aiConsentAccepted else { return model = nil }
            guard model?.api.token != token else { return }
            let api = PagesAPI(token: token, base: NuphosAPI.baseURL(for: token), consentVersion: AccountAPI.aiConsentVersion)
            guard await CardPages.offered(api) else { return }
            let loaded = PageCardModel(api: api, page: page)
            await loaded.load()
            if !Task.isCancelled { model = loaded }
        }
    }

    private func actions(_ model: PageCardModel, _ online: OnlinePage?) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let online {
                Text(verbatim: online.expired ? String(localized: "Expired")
                     : String(localized: "Published on the web") + " · " + online.visibility.label)
                    .font(.footnote).foregroundStyle(Theme.muted)
                PublicationReviewNotice(status: online.reviewStatus, reason: online.reviewReason)
            }
            FlowLayout(spacing: 8) {
                if let online, !online.offline {
                    Button("Share") {
                        model.sheet = .share
                        onSheet(model)
                    }
                    .buttonStyle(.bordered).buttonBorderShape(.roundedRectangle(radius: 10)).tint(Theme.heading)
                    .accessibilityIdentifier("mexerica-page-share")
                }
                if model.publishes {
                    Button {
                        Task {
                            await model.prepare()
                            if model.sheet != nil { onSheet(model) }
                        }
                    } label: {
                        HStack(spacing: 6) {
                            if model.busy { ProgressView().controlSize(.small) }
                            Text(online == nil ? "Publish" : "Update page")
                        }
                    }
                    .buttonStyle(DesignPrimaryButtonStyle(minimumHeight: 36))
                    .disabled(model.busy)
                    .accessibilityIdentifier("mexerica-page-publish")
                }
            }
            if model.sheet == nil, let problem = model.problem {
                Text(verbatim: [problem.title, problem.message].compactMap { $0 }.joined(separator: "\n"))
                    .font(.footnote).foregroundStyle(Theme.danger)
                    .accessibilityIdentifier("mexerica-page-problem")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16).padding(.bottom, 14)
    }
}

extension View {
    /// What a page's card opens over the chat: the question before publishing, or who can open it.
    func pageCardSheet(_ model: Binding<PageCardModel?>) -> some View {
        sheet(item: model) { PageCardSheet(model: $0) }
    }
}

private struct PageCardSheet: View {
    @Bindable var model: PageCardModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    var body: some View {
        Group {
            switch model.sheet {
            case .confirm(let ready):
                ConfirmPublish(model: model, ready: ready)
            case .share:
                if let online = model.publication?.page {
                    SharePageSheet(page: online, busy: model.busy, problem: $model.problem,
                                   onOpen: { Task { await model.open(online, with: openURL) } }) { visibility in
                        Task { await model.share(online, with: visibility) }
                    }
                }
            case nil:
                Color.clear
            }
        }
        .onChange(of: model.sheet == nil) { _, closed in if closed { dismiss() } }
        .onDisappear { model.sheet = nil }
    }
}

private struct ConfirmPublish: View {
    @Bindable var model: PageCardModel
    let ready: ReadyPage

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(verbatim: access)
                    Text(verbatim: usage)
                    if !ready.missing.isEmpty { Text("Some parts may not work online: \(missingWords(ready.missing))") }
                    Button { Task { await model.publish(ready) } } label: {
                        HStack(spacing: 8) {
                            if model.busy { ProgressView() }
                            Text(ready.replaces == nil ? "Publish" : "Update page")
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .prominentButton()
                    .disabled(model.busy)
                    .padding(.top, 8)
                    .accessibilityIdentifier("mexerica-page-confirm")
                }
                .foregroundStyle(Theme.body)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(20)
            }
            .background(Theme.canvas)
            .navigationTitle(ready.replaces == nil ? "Publish this page?" : "Update the published page?")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { model.sheet = nil }.disabled(model.busy) }
            }
        }
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(model.busy)
        .pageProblem($model.problem, active: true)
    }

    private var access: String {
        switch ready.replaces?.visibility {
        case nil: String(localized: "It gets its own address on the web. Only you can open it until you share it.")
        case .link: ready.replaces?.reviewsPublicChanges == true
            ? String(localized: "Public changes are reviewed before they go live.")
            : String(localized: "The address stays the same. Anyone with the link will see this version.")
        case .private: String(localized: "The address stays the same. Only you can open it.")
        }
    }

    private var usage: String {
        guard ready.replaces == nil else { return String(localized: "Updating does not use up your pages for the month.") }
        guard let month = model.publication, month.used < month.limit else { return String(localized: "You have used all your pages for this month.") }
        return String(localized: "You will use \(String(month.used + 1)) of \(String(month.limit)) pages this month.")
    }
}
