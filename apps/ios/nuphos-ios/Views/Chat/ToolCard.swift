// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Charts
import SwiftUI
import WebKit

struct ToolCardView: View {
    let card: ToolCard
    var page: BotPage?
    var onPage: (PageCardModel) -> Void = { _ in }
    let onOpen: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            openButton
            if let page { PageOnCard(page: page, onSheet: onPage) }
        }
        .background(Theme.raised, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.outline))
        .frame(maxWidth: 520, alignment: .leading)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var openButton: some View {
        Button(action: onOpen) {
            Group {
            switch card {
            case .artifact(_, let title, let kind, _):
                HStack(spacing: 16) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(.body.weight(.medium)).foregroundStyle(Theme.heading).lineLimit(2)
                        Text(Self.label(kind)).font(.footnote).foregroundStyle(Theme.muted)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    openBadge
                }
                .padding(.horizontal, 16).padding(.vertical, 14)
            case .chart(_, let chart):
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .top) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(chart.title).font(.body.weight(.medium)).foregroundStyle(Theme.heading).lineLimit(2)
                            if let description = chart.description {
                                Text(description).font(.footnote).foregroundStyle(Theme.muted).lineLimit(2)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        openBadge
                    }
                    ChartBody(chart: chart).frame(height: 180)
                }
                .padding(16)
            }
            }
            .contentShape(RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(card.isChart ? "chart.card" : "artifact.card")
    }

    private var openBadge: some View {
        HStack(spacing: 4) {
            Text("Open")
            LucideIcon("panel-right", size: 12)
        }
        .font(.caption)
        .foregroundStyle(Theme.muted)
        .padding(.horizontal, 8).frame(height: 28)
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(Theme.outline))
    }

    static func label(_ kind: String) -> String {
        switch kind {
        case "html": "HTML"
        case "markdown": String(localized: "Document")
        case "svg": "SVG"
        default: String(localized: "Code")
        }
    }
}

private extension ToolCard {
    var isChart: Bool { if case .chart = self { true } else { false } }
}

/// The card opened over the chat. The screen presents it: a row in the transcript cannot.
struct ToolCardPanel: View {
    let card: ToolCard
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    var body: some View {
        NavigationStack {
            content
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Button { dismiss() } label: { LucideIcon("x") }
                            .accessibilityLabel("Close")
                            .accessibilityIdentifier("toolCard.close")
                    }
                }
        }
        .accessibilityIdentifier("toolCard.panel")
    }

    private var title: String {
        switch card {
        case .artifact(_, let title, _, _): title
        case .chart(_, let chart): chart.title
        }
    }

    @ViewBuilder
    private var content: some View {
        switch card {
        case .artifact(_, _, "html", let content):
            ArtifactWebView(html: content, open: { openURL($0) }).ignoresSafeArea(edges: .bottom)
        case .artifact(_, _, "svg", let content):
            ArtifactWebView(html: "<body style=\"margin:0\">\(content)</body>", open: { openURL($0) }).ignoresSafeArea(edges: .bottom)
        case .artifact(_, _, "markdown", let content):
            ScrollView { AssistantMarkdown(text: content, onLink: open(link:)).padding(16).frame(maxWidth: .infinity, alignment: .leading) }
        case .artifact(_, _, _, let content):
            ScrollView([.vertical, .horizontal]) {
                Text(content).font(.system(.footnote, design: .monospaced)).textSelection(.enabled).padding(16)
            }
        case .chart(_, let chart):
            VStack(alignment: .leading, spacing: 12) {
                if let description = chart.description { Text(description).font(.subheadline).foregroundStyle(Theme.muted) }
                ChartBody(chart: chart)
            }
            .padding(16)
        }
    }

    private func open(link url: URL) {
        if PushNotifications.shared.open(url) { dismiss() } else { openURL(url) }
    }
}

private struct ChartBody: View {
    let chart: ToolCard.Chart

    var body: some View {
        if (chart.type == "pie" || chart.type == "donut"),
           let pie = PieChartData.from(chart, otherLabel: String(localized: "Other")) {
            PieChartBody(data: pie, isDonut: chart.type == "donut")
        } else {
            cartesianChart
        }
    }

    private var cartesianChart: some View {
        Charts.Chart {
            ForEach(Array(chart.rows.enumerated()), id: \.offset) { _, row in
                ForEach(chart.series, id: \.key) { series in
                    if let y = row[series.key]?.numberValue {
                        let x = row[chart.xKey].map(Self.text) ?? ""
                        switch chart.type {
                        case "line":
                            LineMark(x: .value(chart.xKey, x), y: .value(series.label, y)).foregroundStyle(by: .value("Series", series.label))
                        case "area":
                            AreaMark(x: .value(chart.xKey, x), y: .value(series.label, y)).foregroundStyle(by: .value("Series", series.label))
                        default:
                            BarMark(x: .value(chart.xKey, x), y: .value(series.label, y)).foregroundStyle(by: .value("Series", series.label))
                                .position(by: .value("Series", series.label))
                        }
                    }
                }
            }
        }
        .chartLegend(chart.series.count > 1 ? .visible : .hidden)
    }

    private static func text(_ value: JSONValue) -> String {
        switch value {
        case .string(let s): s
        case .number(let n): n.rounded() == n ? String(Int(n)) : String(n)
        case .bool(let b): String(b)
        default: ""
        }
    }
}

/// An artifact's page: its scripts run so it draws, in a store that keeps nothing, with no bridge to
/// the app and no network beyond `ArtifactPage`'s policy. Nothing replaces the page; a link the person
/// taps leaves for the browser.
private struct ArtifactWebView: UIViewRepresentable {
    let html: String
    let open: (URL) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(open: open) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        // Frames the page creates get a fresh window; take WebRTC from them before their script runs.
        configuration.userContentController.addUserScript(
            WKUserScript(source: ArtifactPage.noWebRTC, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.accessibilityIdentifier = "artifact.page"
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped))
        tap.cancelsTouchesInView = false
        tap.delegate = context.coordinator
        view.addGestureRecognizer(tap)
        view.loadHTMLString(ArtifactPage.document(html), baseURL: nil)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, UIGestureRecognizerDelegate {
        let open: (URL) -> Void
        private var gate = TapGate(now: { Int(ProcessInfo.processInfo.systemUptime * 1000) })
        init(open: @escaping (URL) -> Void) { self.open = open }

        @objc func tapped() { gate.tap() }

        func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

        /// Only the page's own load, its anchors and its frames' documents; a tapped link goes to the browser, anything else is dropped.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .cancel }
            let mainFrame = action.targetFrame?.isMainFrame == true
            if ArtifactPage.allows(url: url, mainFrame: mainFrame, other: action.navigationType == .other) { return .allow }
            // A tapped link in the sandboxed page navigates the top window; that is the one way out.
            let tapped = gate.take()
            if mainFrame, action.navigationType == .linkActivated,
               let link = ArtifactPage.linkToOpen(url.absoluteString, tapped: tapped) { open(link) }
            return .cancel
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            let tapped = gate.take()
            if action.navigationType == .linkActivated,
               let link = ArtifactPage.linkToOpen(action.request.url?.absoluteString, tapped: tapped) { open(link) }
            return nil
        }
    }
}
