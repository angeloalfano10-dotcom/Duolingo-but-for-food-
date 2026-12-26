import Foundation

/// Chefs' recipes checked against the pages they came from. The words of the method are our own,
/// and every one links back to the original.
nonisolated struct LibraryDish: Identifiable, Sendable, Decodable {
    var id: String { link }
    let name: String, chef: String, site: String, link: String
    let servings: Int
    /// Zero when the original didn't say.
    let minutes: Int
    let lines: [String]
    let steps: [String]
    /// What readers of the original gave it, out of five. Zero when it has no rating.
    let score: Double
    let votes: Int

    init(from decoder: Decoder) throws {
        var c = try decoder.unkeyedContainer()
        name = try c.decode(String.self); chef = try c.decode(String.self); site = try c.decode(String.self); link = try c.decode(String.self)
        servings = try c.decode(Int.self); minutes = try c.decode(Int.self)
        lines = try c.decode([String].self); steps = try c.decode([String].self)
        score = try c.decode(Double.self); votes = try c.decode(Int.self)
    }
}

enum DishLibrary {
    static let all: [LibraryDish] = {
        guard let url = Bundle.main.url(forResource: "dishes", withExtension: "json"), let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([LibraryDish].self, from: data)) ?? []
    }()
    /// Chefs with the most to cook first.
    static let chefs: [String] = Dictionary(grouping: all, by: \.chef).filter { $0.value.count >= 10 }
        .sorted { ($0.value.count, $1.key) > ($1.value.count, $0.key) }.map(\.key)
    static func dishes(by chef: String) -> [LibraryDish] { all.filter { $0.chef == chef }.sorted { ($0.score, $0.votes) > ($1.score, $1.votes) } }

    static func recipe(from d: LibraryDish) -> Recipe {
        let ingredients = d.lines.compactMap(Engine.ingredient(from:))
        let steps = d.steps.map { CookStep(text: $0, minutes: Engine.minutes(in: $0), meanwhile: nil) }
        let words = d.steps.joined(separator: " ").lowercased()
        var gear: [[Gear]] = []
        if ["oven", "bake", "roast"].contains(where: words.contains) { gear.append([.oven, .airFryer]) }
        if words.contains("blend") { gear.append([.blender]) }
        if gear.isEmpty || ["fry", "simmer", "boil", "saut", "pan"].contains(where: words.contains) { gear.append([.stove]) }
        let guess = d.minutes > 0 ? d.minutes : max(30, steps.compactMap(\.minutes).reduce(15, +))
        var source = "\(d.chef), on \(d.site). Method in our words"
        if d.score > 0 { source += String(format: ". Rated %.1f there", d.score) }
        if d.minutes == 0 { source += ". The time is our estimate" }
        // Allergies are read from the whole line, so nothing is lost to tidying the name.
        let r = Recipe(name: d.name, minutes: guess, servings: max(1, d.servings), source: source, ingredients: ingredients, steps: steps,
                       allergens: Engine.allergens(in: d.lines), gear: gear)
        r.link = URL(string: d.link)
        r.allergensChecked = false
        return r
    }
}
