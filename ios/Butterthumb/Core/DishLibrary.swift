import Foundation

/// The big shelf of dinners. They aren't kitchen-tested, so each one arrives with its allergies unchecked.
nonisolated struct LibraryDish: Identifiable, Sendable, Decodable {
    var id: String { name }
    let name: String, cuisine: String, category: String
    let servings: Int, minutes: Int
    let difficulty: String
    let items: [Item]
    let steps: [Step]

    struct Item: Sendable, Decodable {
        let amount: Double?, unit: String, name: String
        init(from decoder: Decoder) throws {
            var c = try decoder.unkeyedContainer()
            amount = try c.decodeIfPresent(Double.self); unit = try c.decode(String.self); name = try c.decode(String.self)
        }
    }
    struct Step: Sendable, Decodable {
        let text: String, seconds: Int
        init(from decoder: Decoder) throws {
            var c = try decoder.unkeyedContainer()
            text = try c.decode(String.self); seconds = try c.decode(Int.self)
        }
    }
    init(from decoder: Decoder) throws {
        var c = try decoder.unkeyedContainer()
        name = try c.decode(String.self); cuisine = try c.decode(String.self); category = try c.decode(String.self)
        servings = try c.decode(Int.self); minutes = try c.decode(Int.self); difficulty = try c.decode(String.self)
        items = try c.decode([Item].self); steps = try c.decode([Step].self)
    }
}

enum DishLibrary {
    static let all: [LibraryDish] = {
        guard let url = Bundle.main.url(forResource: "dishes", withExtension: "json"), let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([LibraryDish].self, from: data)) ?? []
    }()
    static let cuisines: [String] = Dictionary(grouping: all, by: \.cuisine).filter { $0.value.count >= 12 }.sorted { $0.value.count > $1.value.count }.map(\.key)
    static let source = "Butterthumb collection, not kitchen-tested yet"

    static func recipe(from d: LibraryDish) -> Recipe {
        let ingredients = d.items.map { i in
            Ingredient(amount: i.amount, unit: i.unit, name: i.name, aisle: Engine.aisle(for: i.name),
                       staple: ["salt", "pepper", "olive oil", "water"].contains { i.name.lowercased().contains($0) })
        }
        let steps = d.steps.map { CookStep(text: $0.text, minutes: $0.seconds >= 60 ? $0.seconds / 60 : nil, meanwhile: nil) }
        let words = d.steps.map(\.text).joined(separator: " ").lowercased()
        var gear: [[Gear]] = []
        if ["oven", "bake", "roast"].contains(where: words.contains) { gear.append([.oven, .airFryer]) }
        if words.contains("blend") { gear.append([.blender]) }
        if gear.isEmpty || ["fry", "simmer", "boil", "saut", "pan"].contains(where: words.contains) { gear.append([.stove]) }
        let r = Recipe(name: d.name, minutes: d.minutes, servings: max(1, d.servings), source: source, ingredients: ingredients, steps: steps,
                       allergens: Engine.allergens(in: ingredients.map(\.name)), gear: gear)
        r.allergensChecked = false
        return r
    }
}
