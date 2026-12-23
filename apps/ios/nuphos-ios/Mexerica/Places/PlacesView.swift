// Built only with `MEXERICA_PLACES`, which nothing sets: "Always" location waits for the automations that use it (MEP-1912).
#if MEXERICA_PLACES && os(iOS) && !NUPHOS_SHARE_EXTENSION
import MapKit
import SwiftUI

/// Settings → Places: the saved spots, what was last noticed at each, and the permission it takes.
struct PlacesView: View {
    /// What the sheet is open for. One sheet on the whole list: on a section, which is several rows, it never opens.
    private enum Editing: Identifiable {
        case new, place(SavedPlace)
        var id: String { if case .place(let place) = self { place.id } else { "new" } }
        var place: SavedPlace? { if case .place(let place) = self { place } else { nil } }
    }

    private let monitor = PlaceMonitor.shared
    @State private var editing: Editing?

    var body: some View {
        List {
            if monitor.access != .ready { permission }
            places
        }
        .listRowSeparator(.hidden)
        .scrollContentBackground(.hidden)
        .background(Theme.canvas)
        .navigationTitle("Places")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $editing) { PlaceEditor(place: $0.place) }
    }

    private var places: some View {
        Section {
            if monitor.book.places.isEmpty {
                Text("Save where you work, study or live, and Mexerica notices when you arrive and when you leave.")
                    .foregroundStyle(Theme.body)
            }
            ForEach(monitor.book.places) { place in
                Button { editing = .place(place) } label: { row(place) }
                    .accessibilityIdentifier("place.\(place.id)")
            }
            Button("Add place") { editing = .new }
                .disabled(monitor.book.isFull)
                .accessibilityIdentifier("places.add")
        } footer: {
            VStack(alignment: .leading, spacing: 8) {
                Text("Your places and visits stay on this device. They are not sent to Mexerica or to your Bots, and signing out erases them.")
                Text("Automations by place are not available yet.")
                if monitor.book.isFull { Text("You can save up to 20 places.") }
            }
        }
        .listRowBackground(Theme.surface)
    }

    private var permission: some View {
        Section {
            VStack(alignment: .leading, spacing: 10) {
                Text("Allow location always").font(.headline).foregroundStyle(Theme.heading)
                Text("To notice an arrival with the app closed, iOS needs location set to Always, with Precise Location on.")
                    .font(.subheadline).foregroundStyle(Theme.body)
                Button { monitor.allow() } label: { monitor.access == .ask ? Text("Continue") : Text("Open Settings") }
                    .prominentButton()
                    .accessibilityIdentifier("places.allow")
            }
            .padding(.vertical, 6)
        }
        .listRowBackground(Theme.surface)
    }

    private func row(_ place: SavedPlace) -> some View {
        HStack(spacing: 14) {
            LucideIcon("map-pin", size: 18).frame(width: 24).foregroundStyle(Theme.heading)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: place.name).foregroundStyle(Theme.heading)
                Text(visit(place)).font(.footnote).foregroundStyle(Theme.muted)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private func visit(_ place: SavedPlace) -> String {
        func ago(_ date: Date) -> String { date.formatted(.relative(presentation: .named)) }
        return switch place.lastVisit {
        case .arrived(let date): String(localized: "Arrived \(ago(date))")
        case .left(let date): String(localized: "Left \(ago(date))")
        case nil: String(localized: "No visits yet")
        }
    }
}

/// Adds or changes one place: a name, the pin at the middle of the map, and what to notice.
private struct PlaceEditor: View {
    @Environment(\.dismiss) private var dismiss
    private let monitor = PlaceMonitor.shared
    private let isNew: Bool

    @State private var place: SavedPlace
    /// Where the map is centred, nil for a new place until the person picks a spot.
    @State private var spot: CLLocationCoordinate2D?
    @State private var camera: MapCameraPosition
    @State private var query = ""
    @State private var found: [MKMapItem] = []
    @State private var searched = false
    @State private var failed = false

    init(place: SavedPlace?) {
        isNew = place == nil
        _place = State(initialValue: place ?? SavedPlace(name: "", latitude: 0, longitude: 0))
        let spot = place.map { CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude) }
        _spot = State(initialValue: spot)
        _camera = State(initialValue: spot.map(Self.close) ?? .automatic)
    }

    private static func close(_ spot: CLLocationCoordinate2D) -> MapCameraPosition {
        .region(MKCoordinateRegion(center: spot, latitudinalMeters: 1200, longitudinalMeters: 1200))
    }

    private var named: Bool { !place.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        NavigationStack {
            Form {
                Section("Name") {
                    TextField("For example, Office", text: $place.name)
                        .accessibilityIdentifier("place.name")
                }
                .listRowBackground(Theme.surface)

                spotSection

                Section {
                    Toggle("When I arrive", isOn: $place.arrivals)
                    Toggle("When I leave", isOn: $place.departures)
                }
                .listRowBackground(Theme.surface)

                if !isNew {
                    Section {
                        Button("Delete place", role: .destructive) { if monitor.remove(place.id) { dismiss() } else { failed = true } }
                    }
                    .listRowBackground(Theme.surface)
                }
            }
            .toggleStyle(SwitchColor())
            .scrollContentBackground(.hidden)
            .background(Theme.canvas)
            .navigationTitle(isNew ? Text("New place") : Text("Edit place"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save).disabled(!named || spot == nil).accessibilityIdentifier("place.save")
                }
            }
            .alert("Could not save the place. Try again.", isPresented: $failed) { Button("OK") {} }
            .onAppear { monitor.forgetReading() }
            .onChange(of: monitor.locating) { _, busy in
                if !busy, let here = monitor.here { go(to: here) }
            }
        }
    }

    private var spotSection: some View {
        Section {
            TextField("Search for an address or a place", text: $query)
                .submitLabel(.search)
                .onSubmit { Task { await search() } }
                .accessibilityIdentifier("place.search")
            ForEach(found, id: \.self) { item in
                Button { pick(item) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: item.name ?? "").foregroundStyle(Theme.heading)
                        if let address = item.placemark.title {
                            Text(verbatim: address).font(.footnote).foregroundStyle(Theme.muted).lineLimit(2)
                        }
                    }
                }
            }
            if searched, found.isEmpty { Text("Nothing found").foregroundStyle(Theme.muted) }
            Button { monitor.locate() } label: {
                HStack {
                    Text("Use my current location")
                    if monitor.locating { Spacer(); ProgressView() }
                }
            }
            .disabled(monitor.locating)
            if monitor.locateFailed {
                Text("Could not find where you are. Search for the address or move the map.").foregroundStyle(Theme.danger)
            }
            map
        } header: {
            Text("Where")
        } footer: {
            Text("Move the map to place the pin. Mexerica notices you within about 200 meters of it. The map and the search are from Apple.")
        }
        .listRowBackground(Theme.surface)
    }

    private var map: some View {
        Map(position: $camera) {
            if let spot {
                MapCircle(center: spot, radius: SavedPlace.radius)
                    .foregroundStyle(Theme.actionPrimary.opacity(0.18))
                    .stroke(Theme.actionPrimary, lineWidth: 1.5)
            }
        }
        .onMapCameraChange(frequency: .continuous) { context in
            // Until a spot was picked the map shows a whole region, whose middle is no place.
            if spot != nil || context.camera.distance < 20_000 { spot = context.region.center }
        }
        .overlay {
            if spot != nil {
                LucideIcon("map-pin", size: 32).foregroundStyle(Theme.heading).offset(y: -16).allowsHitTesting(false).accessibilityHidden(true)
            }
        }
        .frame(height: 260)
        .listRowInsets(EdgeInsets())
        .accessibilityIdentifier("place.map")
    }

    private func go(to target: CLLocationCoordinate2D) {
        spot = target
        camera = Self.close(target)
    }

    private func search() async {
        let words = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { return }
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = words
        let items = (try? await MKLocalSearch(request: request).start())?.mapItems ?? []
        guard words == query.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
        found = Array(items.prefix(5))
        searched = true
    }

    private func pick(_ item: MKMapItem) {
        if !named, let name = item.name { place.name = name }
        go(to: item.placemark.coordinate)
        found = []
        searched = false
        query = ""
    }

    private func save() {
        guard let spot else { return }
        // A map that only settled where it was is not a move, and keeps what was noticed there.
        if abs(place.latitude - spot.latitude) > 0.00005 || abs(place.longitude - spot.longitude) > 0.00005 {
            place.latitude = spot.latitude
            place.longitude = spot.longitude
        }
        if monitor.save(place) { dismiss() } else { failed = true }
    }
}
#endif
