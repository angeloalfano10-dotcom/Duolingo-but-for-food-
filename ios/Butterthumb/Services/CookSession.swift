import ActivityKit
import AppIntents
import Foundation
import Observation
import UserNotifications

struct KitchenTimer: Identifiable, Codable, Equatable {
    var id = UUID()
    var step: Int
    var name: String
    /// When it rings. Nil while paused.
    var ends: Date?
    var left: Int
    func remaining(at now: Date = .now) -> Int { ends.map { max(0, Int($0.timeIntervalSince(now).rounded(.up))) } ?? left }
    var running: Bool { ends != nil }
}

/// The dinner being cooked. Saved as it goes, so closing the app never loses your place or a timer.
@Observable final class CookSession {
    static let shared = CookSession()
    private struct Saved: Codable { var recipeID: UUID, name: String, step: Int, stepCount: Int, servings: Int, timers: [KitchenTimer] }

    private(set) var recipeID: UUID?
    private(set) var name = ""
    private(set) var stepCount = 0
    var servings = 2
    var step = 0 { didSet { store() } }
    private(set) var timers: [KitchenTimer] = []
    var isCooking: Bool { recipeID != nil }

    private let file = URL.applicationSupportDirectory.appending(path: "cooking.json")

    private init() {
        guard let data = try? Data(contentsOf: file), let s = try? JSONDecoder().decode(Saved.self, from: data) else { return }
        recipeID = s.recipeID; name = s.name; stepCount = s.stepCount; servings = s.servings; step = s.step; timers = s.timers
    }

    private func store() {
        guard let recipeID else { try? FileManager.default.removeItem(at: file); return }
        try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
        try? JSONEncoder().encode(Saved(recipeID: recipeID, name: name, step: step, stepCount: stepCount, servings: servings, timers: timers)).write(to: file, options: .atomic)
    }

    func start(_ r: Recipe, servings: Int) {
        if recipeID == r.id { self.servings = servings; store(); return }
        end()
        recipeID = r.id; name = r.name; stepCount = r.steps.count; self.servings = servings; step = 0
    }

    func end() {
        timers.forEach { cancel($0) }
        timers = []; recipeID = nil; step = 0
        store()
    }

    func timer(for step: Int) -> KitchenTimer? { timers.first { $0.step == step } }

    func toggleTimer(step: Int, minutes: Int) {
        if let i = timers.firstIndex(where: { $0.step == step }) {
            if timers[i].running { timers[i].left = timers[i].remaining(); timers[i].ends = nil; cancel(timers[i]) }
            else {
                if timers[i].left == 0 { timers[i].left = minutes * 60 }
                timers[i].ends = .now.addingTimeInterval(Double(timers[i].left)); ring(timers[i])
            }
        } else {
            let t = KitchenTimer(step: step, name: "Step \(step + 1)", ends: .now.addingTimeInterval(Double(minutes * 60)), left: minutes * 60)
            timers.append(t); ring(t)
        }
        store()
    }

    func add(minutes: Int, to step: Int) {
        if let i = timers.firstIndex(where: { $0.step == step }) {
            timers[i].left = timers[i].remaining() + minutes * 60
            timers[i].ends = .now.addingTimeInterval(Double(timers[i].left)); ring(timers[i]); store()
        } else { toggleTimer(step: step, minutes: minutes) }
    }

    private func cancel(_ t: KitchenTimer) {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [t.id.uuidString])
        let id = t.id.uuidString
        Task { await Self.hidePan(id) }
    }

    /// The little pan in the Dynamic Island. If it's switched off, the alert still comes.
    private func showPan(_ t: KitchenTimer) {
        guard !ProcessInfo.processInfo.arguments.contains("-noActivity"), let ends = t.ends, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let attributes = PanTimerAttributes(id: t.id.uuidString, dish: name, name: t.name)
        let content = ActivityContent(state: PanTimerAttributes.ContentState(started: .now, ends: ends), staleDate: ends.addingTimeInterval(60))
        Task {
            // Cancelling runs first, so a restarted timer doesn't take its own new pan away.
            await Self.hidePan(t.id.uuidString)
            _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)
        }
    }

    private nonisolated static func hidePan(_ id: String) async {
        for activity in Activity<PanTimerAttributes>.activities where activity.attributes.id == id {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }

    private func ring(_ t: KitchenTimer) {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [t.id.uuidString])
        showPan(t)
        let title = name, id = t.id.uuidString, body = "\(t.name) is done.", wait = Double(max(1, t.remaining()))
        Task {
            let center = UNUserNotificationCenter.current()
            // Asked here, the first time a timer makes it useful.
            if ProcessInfo.processInfo.arguments.contains("-noAsk") { return }
            guard (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { return }
            let c = UNMutableNotificationContent()
            c.title = title; c.body = body; c.sound = .default; c.interruptionLevel = .timeSensitive
            try? await center.add(UNNotificationRequest(identifier: id, content: c, trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)))
        }
    }
}

/// Shows a timer's alert even while the app is open.
final class RingWhileOpen: NSObject, UNUserNotificationCenterDelegate {
    static let shared = RingWhileOpen()
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [.banner, .sound] }
}

struct NextStepIntent: AppIntent {
    static let title: LocalizedStringResource = "Next cooking step"
    static let description = IntentDescription("Moves to the next step of the dinner you're cooking.")

    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        let s = CookSession.shared
        guard s.isCooking else { return .result(dialog: "You're not cooking anything right now.") }
        guard s.step + 1 < s.stepCount else { return .result(dialog: "That was the last step.") }
        s.step += 1
        return .result(dialog: "Step \(s.step + 1) of \(s.stepCount).")
    }
}

struct ButterthumbShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: NextStepIntent(), phrases: ["Next step in \(.applicationName)", "What's next in \(.applicationName)"], shortTitle: "Next step", systemImageName: "forward.fill")
    }
}
