#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import Foundation
import HealthKit

/// Reads steps, sleep and workouts from Apple Health for the device apps (MEP-1785), only to add
/// them up by day (MexericaDeviceAppsHealthRules.swift). It never writes, keeps or logs a figure.
@MainActor
final class MexericaDeviceAppsHealth {
    private typealias Rules = MexericaDeviceAppsHealthRules

    private let store = HKHealthStore()
    private let steps = HKQuantityType(.stepCount)
    private let sleep = HKCategoryType(.sleepAnalysis)
    private var types: Set<HKObjectType> { [steps, sleep, HKObjectType.workoutType()] }

    /// Whether iOS still has to ask. It never tells an app what the person answered, so once asked it
    /// reads as authorized and a kind that was refused comes back empty.
    func status() async -> String {
        guard HKHealthStore.isHealthDataAvailable() else { return "unsupported" }
        let asked = try? await store.statusForAuthorizationRequest(toShare: [], read: types)
        return asked == .unnecessary ? "authorized" : "not_determined"
    }

    /// iOS's own sheet, where the person picks steps, sleep and workouts one by one.
    func ask() async {
        guard HKHealthStore.isHealthDataAvailable() else { return }
        try? await store.requestAuthorization(toShare: [], read: types)
    }

    func dailySummary(_ args: [String: Any]) async throws -> [String: Any] {
        switch await status() {
        case "authorized": break
        case "unsupported": throw Rules.Failure(code: "unsupported", message: "this iPhone has no health data")
        default: throw Rules.Failure(code: "not_authorized", message: "iOS has not been asked for this yet")
        }
        let calendar = Rules.calendar()
        let now = Date()
        let request = try Rules.request(args, now: now, calendar: calendar)
        let wants = { (kind: Rules.Kind) in request.kinds.contains(kind) }
        return Rules.summary(
            request,
            steps: wants(.steps) ? try await readSteps(request, calendar) : [:],
            sleep: wants(.sleep) ? try await readSleep(request, calendar) : [:],
            workouts: wants(.workouts) ? try await readWorkouts(request) : [],
            now: now, calendar: calendar)
    }

    /// Health's own total, which counts a step the iPhone and the watch both saw once.
    private func readSteps(_ request: Rules.Request, _ calendar: Calendar) async throws -> [Date: Int] {
        guard let first = request.days.first else { return [:] }
        let query = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(
                type: steps, predicate: HKQuery.predicateForSamples(withStart: first, end: request.end)),
            options: .cumulativeSum, anchorDate: first, intervalComponents: DateComponents(day: 1))
        let found = try await query.result(for: store)
        var out: [Date: Int] = [:]
        for day in request.days {
            if let sum = found.statistics(for: day)?.sumQuantity() { out[day] = Int(sum.doubleValue(for: .count()).rounded()) }
        }
        return out
    }

    private func readSleep(_ request: Rules.Request, _ calendar: Calendar) async throws -> [Date: Int] {
        guard let first = request.days.first, let last = request.days.last else { return [:] }
        let query = HKSampleQueryDescriptor(
            predicates: [.categorySample(
                type: sleep,
                predicate: HKQuery.predicateForSamples(
                    withStart: Rules.night(first, calendar).start, end: Rules.night(last, calendar).end))],
            sortDescriptors: [])
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        let intervals = try await query.result(for: store)
            .filter { asleep.contains($0.value) }.map { DateInterval(start: $0.startDate, end: $0.endDate) }
        return Rules.sleepMinutes(intervals, days: request.days, calendar: calendar)
    }

    private func readWorkouts(_ request: Rules.Request) async throws -> [Rules.Workout] {
        guard let first = request.days.first else { return [] }
        let query = HKSampleQueryDescriptor(
            predicates: [.workout(HKQuery.predicateForSamples(
                withStart: first, end: request.end, options: .strictStartDate))],
            sortDescriptors: [])
        return try await query.result(for: store).map {
            Rules.Workout(type: Self.name($0.workoutActivityType), start: $0.startDate, minutes: Int(($0.duration / 60).rounded()))
        }
    }

    private static func name(_ type: HKWorkoutActivityType) -> String {
        switch type {
        case .walking: "walking"
        case .running: "running"
        case .cycling: "cycling"
        case .swimming: "swimming"
        case .hiking: "hiking"
        case .traditionalStrengthTraining, .functionalStrengthTraining: "strength training"
        case .highIntensityIntervalTraining: "interval training"
        case .coreTraining: "core training"
        case .crossTraining: "cross training"
        case .mixedCardio: "cardio"
        case .elliptical: "elliptical"
        case .rowing: "rowing"
        case .stairs, .stairClimbing, .stepTraining: "stairs"
        case .yoga: "yoga"
        case .pilates: "pilates"
        case .flexibility, .cooldown: "stretching"
        case .cardioDance, .socialDance: "dance"
        case .soccer: "soccer"
        case .basketball: "basketball"
        case .volleyball: "volleyball"
        case .tennis: "tennis"
        case .martialArts, .boxing, .kickboxing: "martial arts"
        default: "other workout"
        }
    }
}
#endif
