import SwiftUI

struct MexericaAboutView: View {
    @Environment(\.locale) private var locale
    @State private var copyStatus: String.LocalizationValue?
    private let version = MexericaAbout.installedVersion()

    var body: some View {
        let links = AboutLinks.forLocale(locale.identifier)
        List {
            Section {
                LabeledContent("Version") {
                    if let version {
                        Text(verbatim: version).textSelection(.enabled).monospacedDigit()
                    } else {
                        Text("Version unavailable")
                    }
                }
                .accessibilityIdentifier("about.version")
                if version != nil {
                    Button("Copy version", action: copy)
                }
                if let update = links.first(where: { $0.id == MexericaAbout.updateLink }) {
                    Link(destination: update.url) {
                        row("Check for updates", note: "TestFlight beta with limited spots")
                    }
                }
            } footer: {
                if let copyStatus { Text(verbatim: localizedStatus(copyStatus)) }
            }
            .listRowBackground(Theme.surface)

            group("Help", links, .help)
            Section {
                rows(links, .legal)
            } header: {
                Text("Policies")
            } footer: {
                Text("These are the product's policies. Your own privacy choices stay in the app's settings.")
            }
            .listRowBackground(Theme.surface)
            group("Downloads", links, .downloads)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("About Mexerica")
    }

    private func group(_ title: LocalizedStringKey, _ links: [AboutLink], _ kind: AboutLinkGroup) -> some View {
        Section(title) { rows(links, kind) }.listRowBackground(Theme.surface)
    }

    private func rows(_ links: [AboutLink], _ kind: AboutLinkGroup) -> some View {
        ForEach(links.filter { $0.group == kind && $0.id != MexericaAbout.updateLink }) { link in
            Link(destination: link.url) { row(Self.label(link.id)) }
        }
    }

    private func row(_ title: LocalizedStringKey, note: LocalizedStringKey? = nil) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundStyle(Theme.heading)
                if let note { Text(note).font(.caption).foregroundStyle(Theme.muted) }
            }
            Spacer()
            LucideIcon("arrow-up-right").foregroundStyle(Theme.muted).accessibilityHidden(true)
        }
        .contentShape(Rectangle())
    }

    private func copy() {
        let status: String.LocalizationValue = switch MexericaAbout.copyInstalledVersion(version) {
        case .done: "Version copied"
        case .unavailable, .failed: "Couldn't copy. Select the version and copy it by hand."
        }
        copyStatus = status
        AccessibilityNotification.Announcement(localizedStatus(status)).post()
    }

    private func localizedStatus(_ key: String.LocalizationValue) -> String {
        String(localized: LocalizedStringResource(key, locale: locale))
    }

    private static func label(_ id: AboutLinkID) -> LocalizedStringKey {
        switch id {
        case .documentation: "Documentation"
        case .website: "Website"
        case .support: "Contact support"
        case .terms: "Terms of service"
        case .privacy: "Privacy policy"
        case .security: "Security"
        case .subprocessors: "Subprocessors"
        case .license: "License"
        case .notices: "Copyright notices"
        case .artLicense: "Art license"
        case .desktopDownload: "Desktop app for Mac, Windows and Linux"
        case .iosBeta: "iPhone and iPad beta"
        case .chromeStore: "Chrome extension"
        }
    }
}
