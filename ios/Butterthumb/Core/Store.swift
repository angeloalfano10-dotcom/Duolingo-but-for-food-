import SwiftUI
import SwiftData

/// The one place screens read from and write to.
@Observable final class Store {
    /// Kept here because the context stops working if its container goes away.
    private let container: ModelContainer
    let context: ModelContext
    private(set) var recipes: [Recipe] = []
    private(set) var lists: [Dishlist] = []
    private(set) var people: [Person] = []
    private(set) var kitchen: [KitchenItem] = []
    private(set) var shop: [ShopItem] = []
    private(set) var logs: [CookLog] = []
    private(set) var plans: [PlannedDinner] = []

    var gear: Set<Gear> { didSet { save(gear.map(\.rawValue), "gear"); rebuildDeck() } }
    /// Longest dinner allowed tonight. Nil is no rush.
    var maxMinutes: Int? { didSet { rebuildDeck() } }
    /// Short and few things to deal with.
    var lazy = false { didSet { rebuildDeck() } }
    var metric: Bool { didSet { defaults.set(metric, forKey: "metric") } }
    var onboarded: Bool { didSet { defaults.set(onboarded, forKey: "onboarded") } }
    var looksUsed: Int { didSet { defaults.set(looksUsed, forKey: "looksUsed") } }

    /// Tonight's order. Only rebuilt when an answer changes, so plates don't jump around while you look.
    private(set) var deck: [UUID] = []
    var tonight: UUID?
    var message: String?

    private let defaults: UserDefaults
    private func save(_ value: Any, _ key: String) { defaults.set(value, forKey: key) }

    init(container: ModelContainer, defaults: UserDefaults = .standard) {
        self.container = container
        context = container.mainContext
        self.defaults = defaults
        gear = (defaults.stringArray(forKey: "gear")).map { Set($0.compactMap(Gear.init)) } ?? Gear.usual
        metric = defaults.object(forKey: "metric") as? Bool ?? (Locale.current.measurementSystem != .us)
        onboarded = defaults.bool(forKey: "onboarded")
        looksUsed = defaults.integer(forKey: "looksUsed")
        reload()
        seedIfNeeded()
        rebuildDeck()
    }

    private func all<T: PersistentModel>(_ sort: SortDescriptor<T>) -> [T] {
        (try? context.fetch(FetchDescriptor<T>(sortBy: [sort]))) ?? []
    }

    func reload() {
        recipes = all(SortDescriptor(\Recipe.created))
        lists = all(SortDescriptor(\Dishlist.created, order: .reverse))
        people = all(SortDescriptor(\Person.created)).sorted { $0.isYou && !$1.isYou }
        kitchen = all(SortDescriptor(\KitchenItem.added, order: .reverse))
        shop = all(SortDescriptor(\ShopItem.added))
        logs = all(SortDescriptor(\CookLog.date, order: .reverse))
        plans = all(SortDescriptor(\PlannedDinner.date))
    }

    func commit() {
        do { try context.save() } catch { message = "That didn't save. Check your iPhone has free space." }
        reload()
    }

    private func seedIfNeeded() {
        if !recipes.contains(where: \.starter) { Starters.make().forEach(context.insert) }
        // Phones that already have these dinners get any allergen added since.
        for r in recipes where r.starter { r.allergens.formUnion(Engine.allergens(in: r.ingredients.map(\.name))) }
        if !people.contains(where: \.isYou) { context.insert(Person(name: "You", isYou: true)) }
        if kitchen.isEmpty, !onboarded { Starters.basics.forEach { context.insert(KitchenItem(name: $0, useBy: nil)) } }
        commit()
    }

    // MARK: Reading

    func recipe(_ id: UUID?) -> Recipe? { recipes.first { $0.id == id } }
    var saved: [Recipe] { recipes.filter(\.saved) }
    var you: Person { people.first(where: \.isYou) ?? Person(name: "You", isYou: true) }
    var eating: [Person] { people.filter(\.eating) }
    var eatingNames: String { Engine.list(eating.map { $0.isYou ? "you" : $0.name }) }
    func timesMade(_ r: Recipe) -> Int { logs.count { $0.recipeID == r.id } }

    func madeText(_ r: Recipe) -> String {
        switch timesMade(r) { case 0: "Not made yet"; case 1: "Made once"; case 2: "Made twice"; case let n: "Made \(n) times" }
    }

    func rating(_ r: Recipe) -> Double? {
        let all = logs.filter { $0.recipeID == r.id }.flatMap { $0.ratings.values }
        return all.isEmpty ? nil : Double(all.reduce(0, +)) / Double(all.count)
    }

    /// Latest score from each person.
    func ratings(_ r: Recipe) -> [(name: String, plates: Int)] {
        var out: [String: Int] = [:]
        for log in logs.reversed() where log.recipeID == r.id { out.merge(log.ratings) { $1 } }
        return out.sorted { ($0.key == "You" ? 0 : 1, $0.key) < ($1.key == "You" ? 0 : 1, $1.key) }.map { ($0.key, $0.value) }
    }

    // MARK: Allergies

    struct Clash: Equatable { let person: String; let allergen: Allergen }

    func clashes(_ r: Recipe, for group: [Person]? = nil) -> [Clash] {
        (group ?? eating).flatMap { p in p.allergies.intersection(r.allergens).sorted { $0.rawValue < $1.rawValue }.map { Clash(person: p.name, allergen: $0) } }
    }

    /// True when someone eating has an allergy and nobody has checked this recipe.
    func needsCheck(_ r: Recipe) -> Bool { !r.allergensChecked && eating.contains { !$0.allergies.isEmpty } }
    func isSafe(_ r: Recipe) -> Bool { clashes(r).isEmpty && !needsCheck(r) }

    func clashText(_ r: Recipe) -> String? {
        let c = clashes(r)
        guard !c.isEmpty else { return nil }
        var names: [String] = [], foods: [String] = []
        for x in c {
            if !names.contains(x.person) { names.append(x.person) }
            if !foods.contains(x.allergen.rawValue.lowercased()) { foods.append(x.allergen.rawValue.lowercased()) }
        }
        return Engine.list(names) + " can't have " + Engine.list(foods)
    }

    // MARK: Kitchen

    var inKitchen: [KitchenItem] { kitchen.filter { !$0.gone } }

    func has(_ name: String) -> Bool {
        let k = Engine.key(name)
        return kitchen.contains { !$0.gone && Engine.key($0.name) == k } || shop.contains { $0.done && Engine.key($0.name) == k }
    }
    func missing(_ r: Recipe) -> [Ingredient] { r.ingredients.filter { !has($0.name) } }
    func share(_ r: Recipe) -> Double {
        let n = r.ingredients.count
        return n == 0 ? 0 : Double(n - missing(r).count) / Double(n)
    }
    func canCook(_ r: Recipe) -> Bool { r.gear.allSatisfy { choice in choice.isEmpty || choice.contains(where: gear.contains) } }
    func gearText(_ r: Recipe) -> String {
        var names: [String] = []
        for choice in r.gear {
            if let g = (choice.first(where: gear.contains) ?? choice.first)?.rawValue.lowercased(), !names.contains(g) { names.append(g) }
        }
        return Engine.list(names.isEmpty ? ["stove"] : names)
    }

    var soon: [KitchenItem] {
        let limit = Calendar.current.date(byAdding: .day, value: 3, to: .now)!
        return inKitchen.filter { ($0.useBy ?? .distantFuture) <= limit }
    }
    func usesUp(_ r: Recipe) -> [KitchenItem] {
        let keys = Set(r.ingredients.map { Engine.key($0.name) })
        return soon.filter { keys.contains(Engine.key($0.name)) }
    }

    func stock(_ name: String, days: Int?) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        let useBy = days.flatMap { Calendar.current.date(byAdding: .day, value: $0, to: .now) }
        if let old = kitchen.first(where: { Engine.key($0.name) == Engine.key(name) }) {
            old.gone = false; old.useBy = useBy; old.added = .now
        } else {
            let item = KitchenItem(name: Engine.capitalised(name), useBy: useBy)
            context.insert(item); kitchen.insert(item, at: 0)
        }
    }

    // MARK: Tonight

    func fits(_ r: Recipe, ignoringTime: Bool = false, ignoringGear: Bool = false) -> Bool {
        isSafe(r) && (ignoringGear || canCook(r)) && (ignoringTime || (r.minutes <= (maxMinutes ?? .max) && (!lazy || isEasy(r))))
    }

    func isEasy(_ r: Recipe) -> Bool { r.minutes <= 30 && r.ingredients.filter { !$0.staple }.count <= 5 }

    func score(_ r: Recipe) -> Double {
        var s = share(r) * 3 + Double(usesUp(r).count) * 0.8 + (r.saved ? 0.6 : 0) + ((rating(r) ?? 3.5) - 3.5) * 0.5
        if let last = logs.first(where: { $0.recipeID == r.id })?.date {
            let days = Calendar.current.dateComponents([.day], from: last, to: .now).day ?? 99
            if days < 5 { s -= 3 }
        }
        if dislikes(r) != nil { s -= 4 }
        if plans.contains(where: { $0.recipeID == r.id && Calendar.current.isDateInToday($0.date) }) { s += 10 }
        return s
    }

    func rebuildDeck() {
        deck = recipes.filter { fits($0) }.map { ($0.id, score($0)) }.sorted { $0.1 > $1.1 }.map(\.0)
        if tonight == nil || !deck.contains(tonight!) { tonight = deck.first }
    }

    /// For the first run. Gives up time first, then appliances. Never allergies.
    func bestDinners(from pool: [Recipe]) -> (list: [Recipe], exact: Bool) {
        var l = pool.filter { fits($0) }, exact = true
        if l.isEmpty { l = recipes.filter { fits($0, ignoringTime: true) }; exact = false }
        if l.isEmpty { l = recipes.filter { fits($0, ignoringTime: true, ignoringGear: true) } }
        return (l.sorted { share($0) > share($1) }, exact)
    }

    // MARK: Changing things

    func add(_ r: Recipe) { r.saved = true; context.insert(r); commit(); rebuildDeck() }
    /// Takes a dinner off the big shelf, once, so it can be read and cooked like any other.
    func open(_ d: LibraryDish) -> UUID {
        if let have = recipes.first(where: { $0.name == d.name && $0.source == DishLibrary.source }) { return have.id }
        let r = DishLibrary.recipe(from: d)
        context.insert(r); commit(); rebuildDeck()
        return r.id
    }
    func setSaved(_ r: Recipe, _ on: Bool) {
        r.saved = on
        if !on { for l in lists { l.recipeIDs.removeAll { $0 == r.id } } }
        commit(); rebuildDeck()
    }
    func delete(_ r: Recipe) {
        let id = r.id
        for l in lists { l.recipeIDs.removeAll { $0 == id } }
        for p in plans where p.recipeID == id { context.delete(p) }
        if r.starter { r.saved = false } else { context.delete(r) }
        commit(); rebuildDeck()
    }

    @discardableResult func newList(_ name: String, with r: Recipe? = nil) -> Dishlist? {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return nil }
        let l = Dishlist(name: name, recipeIDs: r.map { [$0.id] } ?? [])
        r?.saved = true
        context.insert(l); commit()
        return l
    }
    func toggle(_ r: Recipe, in l: Dishlist) {
        if let i = l.recipeIDs.firstIndex(of: r.id) { l.recipeIDs.remove(at: i) } else { l.recipeIDs.append(r.id); r.saved = true }
        commit()
    }
    func delete(_ l: Dishlist) { context.delete(l); commit() }

    /// Adds what's missing, joining amounts of the same thing. Returns how many were added.
    @discardableResult func shopFor(_ r: Recipe, servings: Int) -> Int {
        let scale = Double(servings) / Double(max(1, r.servings))
        var n = 0
        for i in missing(r) where !shop.contains(where: { Engine.key($0.name) == Engine.key(i.name) }) {
            let item = ShopItem(name: Engine.capitalised(i.name), amount: Engine.amount(i.amount, i.unit, scale: scale, metric: metric), aisle: i.aisle)
            context.insert(item); shop.append(item); n += 1
        }
        commit()
        return n
    }
    func addToShop(_ name: String) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        context.insert(ShopItem(name: Engine.capitalised(name), amount: "", aisle: Engine.aisle(for: name))); commit()
    }
    func putAway() {
        for s in shop where s.done {
            if s.aisle != .other { stock(s.name, days: s.aisle.usualDays) }
            context.delete(s)
        }
        commit(); rebuildDeck()
    }
    func deleteShop(_ s: ShopItem) { context.delete(s); commit() }

    func plan(_ r: Recipe, on date: Date) {
        let day = Calendar.current.startOfDay(for: date)
        for p in plans where Calendar.current.isDate(p.date, inSameDayAs: day) { context.delete(p) }
        context.insert(PlannedDinner(recipeID: r.id, date: day)); commit(); rebuildDeck()
    }
    func unplan(_ p: PlannedDinner) { context.delete(p); commit(); rebuildDeck() }

    func addPerson(_ name: String) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        context.insert(Person(name: name)); commit(); rebuildDeck()
    }
    func delete(_ p: Person) { guard !p.isYou else { return }; context.delete(p); commit(); rebuildDeck() }
    func toggleEating(_ p: Person) {
        p.eating.toggle()
        if eating.isEmpty { p.eating = true }
        commit(); rebuildDeck()
    }
    func toggle(_ a: Allergen, for p: Person) {
        if p.allergies.contains(a) { p.allergies.remove(a) } else { p.allergies.insert(a) }
        commit(); rebuildDeck()
    }

    /// Dishes that have already learned something. Free covers the first three.
    var learnedDishes: Set<UUID> { Set(recipes.filter { r in r.ingredients.contains { $0.previous != nil } || !r.notes.isEmpty }.map(\.id)) }

    func finish(_ r: Recipe, ratings: [String: Int], feel: Set<Feel>, note: String, photo: Data?, learn: Bool) {
        let log = CookLog(recipeID: r.id, recipeName: r.name)
        log.ratings = ratings; log.photo = photo
        let words = ([note.trimmingCharacters(in: .whitespacesAndNewlines)] + Feel.allCases.filter(feel.contains).map { $0.rawValue + "." }).filter { !$0.isEmpty }
        log.note = words.joined(separator: " ")
        context.insert(log)
        let before = RecipeNote.Before(ingredients: r.ingredients, steps: r.steps, minutes: r.minutes)
        if learn {
            let lesson = Engine.learn(feel, r.ingredients, r.steps)
            r.ingredients = lesson.ingredients; r.steps = lesson.steps; r.minutes += lesson.addedMinutes
            if !log.note.isEmpty { r.notes.append(RecipeNote(date: .now, text: log.note, before: before)) }
        }
        r.saved = true
        let used = Set(r.ingredients.map { Engine.key($0.name) })
        for k in kitchen where k.useBy != nil && used.contains(Engine.key(k.name)) { k.gone = true }
        for p in plans where p.recipeID == r.id && Calendar.current.isDateInToday(p.date) { context.delete(p) }
        // Tomorrow is a different dinner.
        tonight = nil
        commit(); rebuildDeck()
    }

    func undoLastLesson(_ r: Recipe) {
        guard let before = r.notes.last?.before else { return }
        r.ingredients = before.ingredients; r.steps = before.steps; r.minutes = before.minutes
        r.notes.removeLast()
        commit(); rebuildDeck()
    }

    /// Who at the table won't eat something in this.
    func dislikes(_ r: Recipe) -> String? {
        let lines = eating.compactMap { p -> String? in
            let found = p.dislikes.filter { d in r.ingredients.contains { $0.name.localizedCaseInsensitiveContains(Engine.key(d)) } }
            return found.isEmpty ? nil : p.name + " won't eat " + Engine.list(found.map { $0.lowercased() })
        }
        return lines.isEmpty ? nil : lines.joined(separator: ". ")
    }
    func setDislikes(_ text: String, for p: Person) {
        p.dislikes = text.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        commit(); rebuildDeck()
    }

    func eraseEverything() {
        for x in recipes { context.delete(x) }
        for x in lists { context.delete(x) }
        for x in people { context.delete(x) }
        for x in kitchen { context.delete(x) }
        for x in shop { context.delete(x) }
        for x in logs { context.delete(x) }
        for x in plans { context.delete(x) }
        commit()
        gear = Gear.usual; maxMinutes = nil; lazy = false; onboarded = false; tonight = nil
        seedIfNeeded(); rebuildDeck()
    }
}
