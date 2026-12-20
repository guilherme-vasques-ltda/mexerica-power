// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
#if !NUPHOS_SHARE_EXTENSION
import SwiftUI

/// Single post-login legal consent screen: Terms of Service and Privacy Policy shown separately,
/// readable in-app, with acceptance blocked until both are checked.
struct LegalConsentView: View {
    @Environment(AuthSession.self) private var session
    let user: NuphosUser
    @State private var termsChecked = false
    @State private var privacyChecked = false
    @State private var readingDoc: LegalDocId?
    @State private var showAccount = false
    @State private var busy = false
    @State private var error: String?

    private var status: LegalConsentStatus? { session.legalConsentStatus }
    private var canAccept: Bool { termsChecked && privacyChecked && !busy && status != nil }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    VStack(spacing: 10) {
                        Image("figurinha-berga-combinado")
                            .resizable()
                            .scaledToFit()
                            .frame(width: 84, height: 84)
                            .accessibilityHidden(true)
                        Text("Before you start, review and accept")
                            .font(.title3.weight(.semibold))
                            .foregroundStyle(Theme.heading)
                            .multilineTextAlignment(.center)
                        Text("Review and accept both documents below to use your Mexerica account. You can read each one right here.")
                            .font(.footnote)
                            .foregroundStyle(Theme.body)
                            .multilineTextAlignment(.center)
                    }
                    .padding(.top, 12)

                    if let status {
                        VStack(spacing: 0) {
                            docRow(
                                doc: .terms,
                                title: String(localized: "Terms of Service"),
                                docStatus: status.terms,
                                checked: $termsChecked
                            )
                            Divider().padding(.leading, 48)
                            docRow(
                                doc: .privacy,
                                title: String(localized: "Privacy Policy"),
                                docStatus: status.privacy,
                                checked: $privacyChecked
                            )
                        }
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(Theme.outline, lineWidth: 1)
                        )
                    } else if let loadError = session.legalConsentError {
                        VStack(spacing: 10) {
                            Text(loadError).font(.footnote).foregroundStyle(.red).multilineTextAlignment(.center)
                            Button("Try again") { Task { await session.loadLegalConsent() } }
                                .buttonStyle(.bordered)
                        }
                        .padding(.vertical, 16)
                    } else {
                        ProgressView().padding(.vertical, 24)
                    }

                    if let error {
                        Text(error).font(.footnote).foregroundStyle(.red).multilineTextAlignment(.center)
                    }
                }
                .padding(.horizontal, 24)
                .padding(.bottom, 20)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 6) {
                    Button {
                        guard let status else { return }
                        busy = true
                        error = nil
                        Task {
                            do {
                                try await session.acceptLegalConsent(
                                    termsVersion: status.terms.requiredVersion,
                                    privacyVersion: status.privacy.requiredVersion
                                )
                            } catch {
                                self.error = String(localized: "Could not save your choice")
                            }
                            busy = false
                        }
                    } label: {
                        Text(busy ? "Saving…" : "Accept and continue").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(DesignPrimaryButtonStyle())
                    .disabled(!canAccept)

                    if !termsChecked || !privacyChecked {
                        Text("Check both Terms of Service and Privacy Policy to continue.")
                            .font(.caption)
                            .foregroundStyle(Theme.muted)
                            .multilineTextAlignment(.center)
                    }

                    Button("Not now — manage my account") { showAccount = true }
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Theme.muted)
                        .frame(minHeight: 44)
                        .disabled(busy)
                }
                .padding(.horizontal, 24)
                .padding(.top, 8)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
                .background(Theme.canvas)
            }
            .background(Theme.canvas)
            .onAppear { syncCheckboxes() }
            .onChange(of: session.legalConsentStatus) { _, _ in syncCheckboxes() }
            .sheet(item: $readingDoc) { doc in LegalDocumentSheet(doc: doc) }
            .sheet(isPresented: $showAccount) { ProfileSheet(user: user) }
        }
    }

    private func syncCheckboxes() {
        guard let status else { return }
        if status.terms.accepted { termsChecked = true }
        if status.privacy.accepted { privacyChecked = true }
    }

    private func docRow(
        doc: LegalDocId,
        title: String,
        docStatus: LegalDocStatus,
        checked: Binding<Bool>
    ) -> some View {
        HStack(spacing: 12) {
            Button {
                checked.wrappedValue.toggle()
            } label: {
                Image(systemName: checked.wrappedValue ? "checkmark.square.fill" : "square")
                    .font(.title3)
                    .foregroundStyle(checked.wrappedValue ? Theme.actionPrimary : Theme.muted)
                    .frame(width: 28, height: 44)
            }
            .buttonStyle(.plain)
            .disabled(busy)
            .accessibilityLabel(doc == .terms
                ? String(localized: "I read and accept the Terms of Service")
                : String(localized: "I read and accept the Privacy Policy"))

            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.heading)
                HStack(spacing: 6) {
                    LegalStatusBadge(accepted: docStatus.accepted)
                    Text(verbatim: "v\(docStatus.requiredVersion)")
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
            .onTapGesture { if !busy { checked.wrappedValue.toggle() } }

            Button("Read") { readingDoc = doc }
                .font(.caption.weight(.semibold))
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(busy)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
    }
}

struct LegalStatusBadge: View {
    let accepted: Bool

    var body: some View {
        Text(accepted ? "Accepted" : "Pending")
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .foregroundStyle(accepted ? Theme.success : Theme.attention)
            .background(
                Capsule().fill((accepted ? Theme.success : Theme.attention).opacity(0.14))
            )
    }
}

/// In-app reader for the official published Terms of Service or Privacy Policy from mexerica.app.
struct LegalDocumentSheet: View {
    @Environment(AuthSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    let doc: LegalDocId
    @State private var payload: LegalDocumentPayload?
    @State private var loading = true
    @State private var error: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if loading {
                        ProgressView()
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 40)
                    } else if let error {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(error).font(.footnote).foregroundStyle(.red)
                            Button("Try again") { Task { await load() } }.buttonStyle(.bordered)
                        }
                    } else if let payload, payload.unavailable == true {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Could not load the official document right now. You can open it in your browser.")
                                .font(.footnote)
                                .foregroundStyle(Theme.body)
                            Button("Try again") { Task { await load() } }.buttonStyle(.bordered)
                        }
                    } else if let payload {
                        if let updated = payload.updatedLabel {
                            Text(updated)
                                .font(.caption)
                                .foregroundStyle(Theme.muted)
                            Divider()
                        }
                        ForEach(Array(payload.sections.enumerated()), id: \.offset) { _, section in
                            VStack(alignment: .leading, spacing: 6) {
                                if let heading = section.heading {
                                    Text(heading)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(Theme.heading)
                                        .padding(.top, 4)
                                }
                                ForEach(Array(section.paragraphs.enumerated()), id: \.offset) { _, paragraph in
                                    Text(paragraph)
                                        .font(.footnote)
                                        .foregroundStyle(Theme.body)
                                }
                            }
                        }
                    }
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(Theme.canvas)
            .navigationTitle(payload?.title ?? (doc == .terms ? String(localized: "Terms of Service") : String(localized: "Privacy Policy")))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Image("mexeriquinha-berga")
                        .resizable()
                        .scaledToFit()
                        .frame(width: 24, height: 24)
                        .accessibilityHidden(true)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Close") { dismiss() }
                }
            }
            .safeAreaInset(edge: .bottom) {
                let targetURL = payload.flatMap { URL(string: $0.url) } ?? doc.fallbackURL
                HStack {
                    Link("Open on mexerica.app", destination: targetURL)
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(Theme.link)
                    Spacer()
                    Button("Close") { dismiss() }
                        .buttonStyle(.borderedProminent)
                        .tint(Theme.actionPrimary)
                        .controlSize(.small)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .background(Theme.surface)
            }
        }
        .task { await load() }
    }

    private func load() async {
        loading = true
        error = nil
        guard let token = session.token else {
            loading = false
            return
        }
        do {
            payload = try await LegalConsentAPI.document(doc, token: token)
        } catch {
            self.error = String(localized: "Could not load the official document right now. You can open it in your browser.")
        }
        loading = false
    }
}

/// Account section showing each legal document's acceptance state, version, date, and in-app reader.
struct LegalConsentAccountSection: View {
    @Environment(AuthSession.self) private var session
    @State private var readingDoc: LegalDocId?

    var body: some View {
        if let status = session.legalConsentStatus {
            Section {
                HStack(spacing: 10) {
                    Image("mexeriquinha-berga")
                        .resizable()
                        .scaledToFit()
                        .frame(width: 34, height: 34)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Terms and Privacy")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Theme.heading)
                        Text("Acceptance record saved on your Mexerica account.")
                            .font(.caption)
                            .foregroundStyle(Theme.muted)
                    }
                }
                accountRow(doc: .terms, title: String(localized: "Terms of Service"), status: status.terms)
                accountRow(doc: .privacy, title: String(localized: "Privacy Policy"), status: status.privacy)
            } header: {
                Text("Terms and Privacy")
            }
            .listRowBackground(Theme.surface)
            .sheet(item: $readingDoc) { doc in LegalDocumentSheet(doc: doc) }
        }
    }

    private func accountRow(doc: LegalDocId, title: String, status: LegalDocStatus) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(title).font(.subheadline.weight(.medium)).foregroundStyle(Theme.heading)
                    LegalStatusBadge(accepted: status.accepted)
                }
                Text(summaryText(for: status))
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
            }
            Spacer(minLength: 8)
            Button("Read") { readingDoc = doc }
                .font(.caption.weight(.semibold))
                .buttonStyle(.bordered)
                .controlSize(.small)
        }
        .padding(.vertical, 2)
    }

    private func summaryText(for doc: LegalDocStatus) -> String {
        let version = doc.version ?? doc.requiredVersion
        if doc.accepted, let iso = doc.acceptedAt, let formatted = formatISO(iso) {
            return String(localized: "Version \(version) · Accepted on \(formatted)")
        }
        return String(localized: "Version \(version) · Not accepted yet")
    }

    private func formatISO(_ iso: String) -> String? {
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = parser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
        guard let date else { return nil }
        return date.formatted(date: .numeric, time: .shortened)
    }
}
#endif
