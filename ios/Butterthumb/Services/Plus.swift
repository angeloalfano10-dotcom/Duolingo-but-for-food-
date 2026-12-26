import StoreKit
import SwiftUI

/// Butterthumb Plus. Your own recipes and history are never locked.
@Observable final class Plus {
    static let group = "butterthumb.plus"
    static let products = ["app.butterthumb.plus.yearly", "app.butterthumb.plus.monthly"]
    static let freeDishes = 3
    static let freeLooks = 5

    private(set) var active = false
    private var listener: Task<Void, Never>?

    init() {
        listener = Task { [weak self] in
            for await update in Transaction.updates {
                if case .verified(let t) = update { await t.finish() }
                await self?.refresh()
            }
        }
        Task { await refresh() }
    }

    func refresh() async {
        var on = false
        for await entry in Transaction.currentEntitlements {
            if case .verified(let t) = entry, Self.products.contains(t.productID), t.revocationDate == nil { on = true }
        }
        active = on
    }

    func canLearn(_ r: Recipe, _ store: Store) -> Bool {
        let used = store.learnedDishes
        return active || used.contains(r.id) || used.count < Self.freeDishes
    }
    func canLook(_ store: Store) -> Bool { active || store.looksUsed < Self.freeLooks }
}
