import SwiftUI

struct PageProblem {
    let title: String
    var message: String?

    init(title: String) { self.title = title }

    /// `failed` is what could not be done; the reason comes from the server when it has one.
    init(_ failed: String?, _ error: Error) {
        let reason = pagesRefusal((error as? BotStorageAPI.Failed)?.code) ?? BotStorageAPI.message(error) ?? String(localized: "Try again.")
        title = failed ?? reason
        message = failed == nil ? nil : reason
    }
}

extension View {
    func pageProblem(_ problem: Binding<PageProblem?>, active: Bool) -> some View {
        alert(problem.wrappedValue?.title ?? "", isPresented: Binding(get: { active && problem.wrappedValue != nil }, set: { if !$0 { problem.wrappedValue = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            if let message = problem.wrappedValue?.message { Text(message) }
        }
    }
}

extension PageVisibility {
    var icon: String { self == .link ? "link" : "lock" }
    var label: String { self == .link ? String(localized: "Anyone with the link") : String(localized: "Only you") }
    var help: String {
        self == .link ? String(localized: "Opens without signing in. The link can be passed on.") : String(localized: "Opens from Mexerica, with your account.")
    }
}

/// Settings › My pages: what the person has online, who opens it and the month's usage.
struct MyPagesView: View {
    let api: PagesAPI
    /// The card in the chat publishes here too, so the texts point to it.
    let publishes: Bool
    @Environment(\.openURL) private var openURL
    @State private var list: Publications?
    @State private var loadFailed = false
    @State private var query = ""
    @State private var busy = false
    @State private var sharing: String?
    @State private var renaming: OnlinePage?
    @State private var draft = ""
    @State private var deleting: OnlinePage?
    @State private var problem: PageProblem?
    @State private var moderation = ModerationState()

    private var shared: OnlinePage? { list?.pages.first { $0.id == sharing } }

    var body: some View {
        List {
            Section {
                Text("Pages your Bots made and you published on the web.")
                    .font(Theme.Text.secondary).foregroundStyle(Theme.muted)
                    .listRowBackground(Color.clear)
                if moderation.features.pages {
                    Button("Report page") { moderation.report(.page("")) }
                        .accessibilityIdentifier("moderation.reportPageLink")
                }
            }
            if loadFailed {
                Section {
                    HStack {
                        Text("Could not load your pages.").foregroundStyle(Theme.body)
                        Spacer()
                        Button("Try again") { Task { await load() } }
                    }
                }
                .listRowBackground(Theme.surface)
            }
            if let list {
                Section { usage(list) }.listRowBackground(Theme.surface)
                pages(list.pages)
            } else if !loadFailed {
                ProgressView().accessibilityLabel("Loading…").frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("My pages")
        .navigationBarTitleDisplayMode(.inline)
        .accessibilityIdentifier("mexerica-pages")
        .moderation(moderation, api: ModerationAPI(token: api.token, base: api.base))
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: Binding(get: { shared != nil }, set: { if !$0 { sharing = nil } })) {
            if let shared {
                SharePageSheet(page: shared, busy: busy, problem: $problem, onOpen: { open(shared) }) { visibility in
                    change(String(localized: "Could not change who can open the page")) { try await api.share(shared, with: visibility) }
                }
            }
        }
        .alert("Rename", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } }), presenting: renaming) { page in
            TextField("Name", text: $draft)
            Button("Cancel", role: .cancel) {}
            Button("Save") { rename(page) }
        }
        .alert(list?.erasesDrive == true ? String(localized: "Delete page") : String(localized: "Delete this page from the web?"),
               isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { page in
            let purge = list?.erasesDrive == true
            Button("Delete page", role: .destructive) { change(nil) { try await api.delete(page, purge: purge) } }
            Button("Cancel", role: .cancel) {}
        } message: { page in
            Text(verbatim: page.title + "\n" + deletion(page))
        }
        .pageProblem($problem, active: shared == nil)
    }

    @ViewBuilder private func usage(_ list: Publications) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("\(String(list.used)) of \(String(list.limit)) new pages this month").foregroundStyle(Theme.heading)
            ProgressView(value: list.limit > 0 ? min(1, Double(list.used) / Double(list.limit)) : 1)
                .tint(list.used >= list.limit ? Theme.warning : Theme.actionPrimary)
                .accessibilityHidden(true)
            Group {
                if let renewsAt = list.renewsAt { Text("Renews \(renewalDay(renewsAt))") }
                Text("Updating a page keeps its address and does not count. Deleting does not give one back.")
            }
            .font(Theme.Text.secondary).foregroundStyle(Theme.muted)
        }
        .padding(.vertical, 4)
    }

    /// The server counts the month in São Paulo, so the day is that one wherever the person is.
    private func renewalDay(_ date: Date) -> String {
        Date.FormatStyle(locale: HistoryTime.appLanguage, timeZone: TimeZone(identifier: "America/Sao_Paulo") ?? .current)
            .day().month(.wide).format(date)
    }

    @ViewBuilder private func pages(_ pages: [OnlinePage]) -> some View {
        if pages.isEmpty {
            Text(publishes ? "Nothing published yet. Ask a Bot for a page and choose Publish on its card."
                 : "Nothing published yet. In Mexerica on your computer, ask a Bot for a page and choose Publish on its card.")
                .foregroundStyle(Theme.muted).listRowBackground(Color.clear)
                .accessibilityIdentifier("mexerica-pages-empty")
        } else {
            let shown = matchingPages(pages, query)
            Section {
                HStack(spacing: 10) {
                    LucideIcon("search", size: 18).foregroundStyle(Theme.muted)
                    TextField("Search pages", text: $query)
                        .autocorrectionDisabled()
                        .accessibilityIdentifier("mexerica-pages-search")
                }
                ForEach(shown) { page in row(page) }
                if shown.isEmpty { Text("Nothing matches.").foregroundStyle(Theme.muted) }
            }
            .listRowBackground(Theme.surface)
        }
    }

    private func row(_ page: OnlinePage) -> some View {
        HStack(spacing: Theme.Space.small) {
            Button { open(page) } label: {
                VStack(alignment: .leading, spacing: 3) {
                    Text(verbatim: page.title).foregroundStyle(Theme.heading)
                    Group {
                        Text(verbatim: page.url.host() ?? "")
                        HStack(spacing: 6) {
                            LucideIcon(page.visibility.icon, size: 13)
                            Text(verbatim: [page.visibility.label, page.updatedAt.map { HistoryTime.stamp($0) }].compactMap { $0 }.joined(separator: " · "))
                        }
                        PublicationReviewNotice(status: page.reviewStatus, reason: page.reviewReason)
                        if page.deleting {
                            Text("Deletion incomplete").foregroundStyle(Theme.warning)
                        } else if page.expired {
                            Text("Expired").foregroundStyle(Theme.warning)
                        } else if let expiresAt = page.expiresAt {
                            let day = renewalDay(Date(timeIntervalSince1970: TimeInterval(expiresAt)))
                            Text("Expires: \(day)").foregroundStyle(TimeInterval(expiresAt) - Date().timeIntervalSince1970 <= 7 * 86400 ? Theme.warning : Theme.muted)
                        }
                        if page.outdated {
                            Text(publishes ? "The Drive has a newer version. Update it on the card in the chat."
                                 : "The Drive has a newer version. Update it in Mexerica on your computer, on the card in the chat.")
                        }
                    }
                    .font(Theme.Text.secondary).foregroundStyle(Theme.muted)
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(.rect)
            }
            .disabled(page.offline)
            .accessibilityHint("Open")
            .accessibilityIdentifier("mexerica-page-\(page.id)")
            Menu {
                if !page.offline {
                    Button("Open") { open(page) }
                    Button("Share") { sharing = page.id }
                    if moderation.features.pages && page.visibility == .link {
                        Button("Report page") { moderation.report(.page(page.url.absoluteString)) }
                    }
                }
                if page.expiresAt != nil && !page.deleting {
                    Button("Renew page") { change(nil) { try await api.renew(page) } }
                }
                Button("Rename") {
                    draft = page.title
                    renaming = page
                }
                Button("Delete page", role: .destructive) { deleting = page }
            } label: {
                LucideIcon("ellipsis", size: 18).foregroundStyle(Theme.muted).frame(width: 44, height: 44).contentShape(.rect)
            }
            .accessibilityLabel("Actions for \(page.title)")
            .accessibilityIdentifier("mexerica-page-menu-\(page.id)")
        }
        .buttonStyle(.borderless)
        .disabled(busy)
    }

    private func deletion(_ page: OnlinePage) -> String {
        if list?.erasesDrive == true {
            return String(localized: "The page and all its versions in the Bot’s Drive are deleted permanently.")
        }
        let address = String(localized: "The address stops working for everyone and cannot be used again.")
        return page.inDrive ? address + " " + String(localized: "The file stays in the Bot’s Drive.") : address
    }

    private func load() async {
        loadFailed = false
        do {
            list = try await api.list()
        } catch {
            if !Task.isCancelled { loadFailed = true }
        }
    }

    private func run(_ failed: String?, _ action: @escaping () async throws -> Void) {
        guard !busy else { return }
        busy = true
        Task {
            do {
                try await action()
            } catch {
                problem = PageProblem(failed, error)
            }
            busy = false
        }
    }

    private func change(_ failed: String?, _ action: @escaping () async throws -> Void) {
        run(failed) {
            let result: Result<Void, Error>
            do { result = .success(try await action()) } catch { result = .failure(error) }
            await load()
            try result.get()
        }
    }

    private func rename(_ page: OnlinePage) {
        let title = String(draft.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120))
        guard !title.isEmpty, title != page.title else { return }
        change(String(localized: "Could not rename")) { try await api.rename(page, to: title) }
    }

    private func open(_ page: OnlinePage) {
        let failed = String(localized: "Could not open in browser")
        run(failed) {
            openURL(try await api.link(page)) { accepted in
                if !accepted { problem = PageProblem(title: failed) }
            }
        }
    }
}

/// Who opens the page, its address, and the ways to pass it on.
struct SharePageSheet: View {
    let page: OnlinePage
    let busy: Bool
    @Binding var problem: PageProblem?
    let onOpen: () -> Void
    let onVisibility: (PageVisibility) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var copied = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: page.title).foregroundStyle(Theme.heading)
                        Text(verbatim: page.url.absoluteString).font(Theme.Text.secondary).foregroundStyle(Theme.muted).textSelection(.enabled)
                        PublicationReviewNotice(status: page.reviewStatus, reason: page.reviewReason)
                    }
                }
                Section("Who can open it") {
                    ForEach(PageVisibility.allCases, id: \.self) { option in choice(option) }
                    if page.visibility == .private && page.reviewStatus == "pending" {
                        Button("Cancel request") { onVisibility(.private) }.disabled(busy)
                    }
                }
                Section {
                    if !page.reviewsPublicChanges || page.visibility == .link {
                        ShareLink(item: page.url) { Text("Share link") }
                        Button(copied ? "Link copied" : "Copy link") {
                            UIPasteboard.general.string = page.url.absoluteString
                            copied = true
                        }
                        .accessibilityIdentifier("mexerica-pages-copy-link")
                    }
                    Button("Open", action: onOpen).disabled(busy)
                }
            }
            .listRowBackground(Theme.surface)
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle("Share")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .pageProblem($problem, active: true)
    }

    private func choice(_ option: PageVisibility) -> some View {
        Button {
            if option != page.visibility { onVisibility(option) }
        } label: {
            HStack(spacing: Theme.Space.medium) {
                LucideIcon(option.icon, size: 18).foregroundStyle(Theme.muted)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: option.label).foregroundStyle(Theme.heading)
                    Text(verbatim: option == .link && page.reviewsPublicChanges
                         ? String(localized: "Public changes are reviewed before they go live.") : option.help)
                        .font(Theme.Text.secondary).foregroundStyle(Theme.muted)
                }
                Spacer()
                if option == page.visibility { LucideIcon("check", size: 18).foregroundStyle(Theme.heading) }
            }
            .contentShape(.rect)
        }
        .disabled(busy)
        .accessibilityAddTraits(option == page.visibility ? .isSelected : [])
        .accessibilityIdentifier("mexerica-pages-access-\(option.rawValue)")
    }
}

struct PublicationReviewNotice: View {
    let status: String?
    let reason: String?

    var body: some View {
        if let label {
            Text(verbatim: [label, detail].compactMap { $0 }.joined(separator: " · "))
                .font(Theme.Text.secondary)
                .foregroundStyle(Theme.muted)
        }
    }

    private var label: String? {
        switch status {
        case "pending": String(localized: "In review")
        case "approved": String(localized: "Approved for publication")
        case "rejected": String(localized: "Rejected for publication")
        default: nil
        }
    }

    private var detail: String? {
        guard status == "rejected" else { return nil }
        switch reason {
        case "unsafe_preview": return String(localized: "Cannot preview safely.")
        case "offensive_content": return String(localized: "Offensive content.")
        case "private_information": return String(localized: "Exposes private information.")
        default: return nil
        }
    }
}
