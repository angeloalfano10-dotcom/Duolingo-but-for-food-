import ActivityKit
import Foundation

/// A kitchen timer as the Dynamic Island and Lock Screen see it.
nonisolated struct PanTimerAttributes: ActivityAttributes {
    nonisolated struct ContentState: Codable, Hashable {
        var started: Date
        var ends: Date
    }
    var id: String
    var dish: String
    var name: String
}
