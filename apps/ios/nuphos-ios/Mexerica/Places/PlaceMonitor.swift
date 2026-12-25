// Built only with `MEXERICA_PLACES`, which nothing sets: "Always" location waits for the automations that use it (MEP-1912).
#if MEXERICA_PLACES && os(iOS) && !NUPHOS_SHARE_EXTENSION
import CoreLocation
import Observation
import UIKit

/// Notices when the person arrives at a saved place or leaves it, with the app closed too. iOS does the
/// watching and opens the app only at a border; the app never follows the person around. What it
/// notices stays on this device (`PlaceStore`).
///
/// It uses `CLLocationManager`'s areas and not `CLMonitor`: developers report that one losing and
/// repeating events in the background on iOS 26 (https://developer.apple.com/forums/thread/806783).
@MainActor
@Observable
final class PlaceMonitor: NSObject {
    static let shared = PlaceMonitor()

    enum Access: Equatable {
        /// Never asked, or allowed only while the app is open: iOS can still show its question.
        case ask
        /// Only the person can change it now, in iOS Settings.
        case settings
        case ready
    }

    private(set) var book = PlaceBook()
    private(set) var access = Access.ask
    /// Where the person is, read once after they tapped the button for it.
    private(set) var here: CLLocationCoordinate2D?
    private(set) var locating = false
    private(set) var locateFailed = false

    @ObservationIgnored private var account: String?
    /// The list was read; until then nothing is saved over it.
    @ObservationIgnored private var loaded = false
    @ObservationIgnored private var manager: CLLocationManager?
    @ObservationIgnored private let store = PlaceStore.standard
    private nonisolated static let prefix = "mexerica.place."
    private static let askedKey = "places.askedAlways"

    /// At every launch, also the ones iOS makes for a border with nobody looking: the event is given
    /// only to a manager that is already there.
    func launch() {
        guard manager == nil else { return }
        let manager = CLLocationManager()
        manager.delegate = self
        self.manager = manager
        #if DEBUG
        if CommandLine.arguments.contains("-places-preview") { return preview() }
        guard !PreviewIsolation.isActive else { return }
        #endif
        let accounts = SavedAccounts()
        // The Keychain cannot be read before the first unlock: the areas stay as they are.
        guard accounts.error == nil else { return }
        follow(accounts.active?.token == nil ? nil : accounts.active?.id)
    }

    /// The account in use changed. Another account's places are not watched, and are there when it is back.
    func follow(_ account: String?) {
        #if DEBUG
        if CommandLine.arguments.contains("-places-preview") { return }
        #endif
        if account == self.account, loaded || account == nil { return sync() }
        self.account = account
        book = PlaceBook()
        loaded = false
        if let account, let read = try? store.load(account) {
            book = read
            loaded = true
        }
        if account == nil || loaded { sync() }
    }

    /// The person signed out of the account on this device.
    func erase(_ account: String) {
        store.erase(account)
        if self.account == account { follow(nil) }
    }

    #if DEBUG
    /// `-places-preview`: two made-up places for the screenshots, on an account of its own.
    private func preview() {
        account = "places-preview"
        loaded = true
        book = PlaceBook()
        book.save(SavedPlace(id: "office", name: "Office", latitude: -23.5614, longitude: -46.6559))
        book.crossed("office", arriving: true, at: .now.addingTimeInterval(-7200))
        book.save(SavedPlace(id: "gym", name: "Gym", latitude: -23.5505, longitude: -46.6333, departures: false))
        readAccess()
    }
    #endif

    // MARK: The list

    func save(_ place: SavedPlace) -> Bool { change { $0.save(place) } }

    func remove(_ id: String) -> Bool { change { $0.remove(id); return true } }

    private func change(_ edit: (inout PlaceBook) -> Bool) -> Bool {
        guard let account, loaded else { return false }
        var next = book
        guard edit(&next) else { return false }
        do { try store.save(next, account) } catch { return false }
        book = next
        sync()
        return true
    }

    /// What iOS noticed. When the file cannot be written the list on screen still tells it.
    private func note(_ edit: (inout PlaceBook) -> Void) {
        guard let account, loaded else { return }
        var next = book
        edit(&next)
        guard next != book else { return }
        book = next
        try? store.save(next, account)
    }

    // MARK: Permission

    /// Asks iOS for "Always", or opens Settings where it no longer asks.
    func allow() {
        guard access == .ask else {
            if let settings = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(settings) }
            return
        }
        UserDefaults.standard.set(true, forKey: Self.askedKey)
        manager?.requestAlwaysAuthorization()
        readAccess()
    }

    private func readAccess() {
        guard let manager else { return }
        let asked = UserDefaults.standard.bool(forKey: Self.askedKey)
        access = switch manager.authorizationStatus {
        case .authorizedAlways: manager.accuracyAuthorization == .fullAccuracy ? .ready : .settings
        case .authorizedWhenInUse: asked ? .settings : .ask
        case .notDetermined: .ask
        default: .settings
        }
    }

    /// One reading, for the button that puts the pin where the person is.
    func locate() {
        guard let manager, !locating else { return }
        locateFailed = false
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            locating = true
            manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
            manager.requestLocation()
        case .notDetermined:
            locating = true
            manager.requestWhenInUseAuthorization()
        default:
            locateFailed = true
        }
    }

    /// A reading belongs to the screen that asked for it.
    func forgetReading() {
        here = nil
        locateFailed = false
    }

    private func located(_ spot: CLLocationCoordinate2D?) {
        guard locating else { return }
        locating = false
        here = spot
        locateFailed = spot == nil
    }

    // MARK: The areas iOS watches

    /// Makes iOS watch exactly the places that are switched on, and nothing without "Always".
    private func sync() {
        guard let manager else { return }
        readAccess()
        let wanted = access == .ready && CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self) ? book.watched : []
        let ours = manager.monitoredRegions.filter { $0.identifier.hasPrefix(Self.prefix) }
        var kept = Set<String>()
        for region in ours {
            let place = wanted.first { Self.prefix + $0.id == region.identifier }
            if let place, let area = region as? CLCircularRegion, abs(area.center.latitude - place.latitude) < 0.00001,
               abs(area.center.longitude - place.longitude) < 0.00001 {
                kept.insert(place.id)
            } else {
                manager.stopMonitoring(for: region)
            }
        }
        for place in wanted where !kept.contains(place.id) {
            note { $0.restart(place.id) }
            let center = CLLocationCoordinate2D(latitude: place.latitude, longitude: place.longitude)
            let region = CLCircularRegion(center: center, radius: min(SavedPlace.radius, manager.maximumRegionMonitoringDistance),
                                          identifier: Self.prefix + place.id)
            // Both borders always: a departure is what makes the next arrival news.
            region.notifyOnEntry = true
            region.notifyOnExit = true
            manager.startMonitoring(for: region)
        }
    }

    private nonisolated static func place(_ region: CLRegion?) -> String? {
        guard let id = region?.identifier, id.hasPrefix(prefix) else { return nil }
        return String(id.dropFirst(prefix.count))
    }
}

/// The manager was made on the main thread, so iOS calls back on it.
extension PlaceMonitor: CLLocationManagerDelegate {
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        MainActor.assumeIsolated {
            if locating {
                switch self.manager?.authorizationStatus {
                case .authorizedAlways, .authorizedWhenInUse: self.manager?.requestLocation()
                case .notDetermined: break
                default: located(nil)
                }
            }
            sync()
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didStartMonitoringFor region: CLRegion) {
        guard Self.place(region) != nil else { return }
        manager.requestState(for: region)
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didDetermineState state: CLRegionState, for region: CLRegion) {
        guard let id = Self.place(region), state != .unknown else { return }
        MainActor.assumeIsolated { note { $0.settle(id, inside: state == .inside) } }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
        guard let id = Self.place(region) else { return }
        MainActor.assumeIsolated { note { $0.crossed(id, arriving: true, at: .now) } }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
        guard let id = Self.place(region) else { return }
        MainActor.assumeIsolated { note { $0.crossed(id, arriving: false, at: .now) } }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let spot = locations.last { $0.horizontalAccuracy >= 0 }?.coordinate
        MainActor.assumeIsolated { located(spot) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        MainActor.assumeIsolated { located(nil) }
    }
}
#endif
