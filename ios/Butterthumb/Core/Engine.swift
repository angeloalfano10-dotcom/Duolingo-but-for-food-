import Foundation

// Plain rules with no screens or storage in them, so every one can be tested.

nonisolated enum Aisle: String, Codable, CaseIterable, Sendable {
    case produce = "Fruit and veg", meat = "Fish and meat", fridge = "Fridge", cupboard = "Cupboard", other = "Other"

    /// Days a fresh item usually keeps. Nil means it keeps for months.
    var usualDays: Int? {
        switch self {
        case .produce: 6
        case .meat: 2
        case .fridge: 7
        case .cupboard, .other: nil
        }
    }
}

nonisolated struct Ingredient: Codable, Hashable, Identifiable, Sendable {
    var id = UUID()
    var amount: Double?
    var unit = ""
    var name: String
    var aisle: Aisle = .cupboard
    /// Something most kitchens already have.
    var staple = false
    /// The amount before the recipe last learned something.
    var previous: Double?
    /// The source didn't give this amount, so it needs checking.
    var guessed = false
}

nonisolated struct CookStep: Codable, Hashable, Identifiable, Sendable {
    var id = UUID()
    /// {0} is replaced by the scaled amount of ingredient 0.
    var text: String
    var minutes: Int?
    var meanwhile: String?
}

nonisolated struct RecipeNote: Codable, Hashable, Sendable {
    var date: Date
    var text: String
    /// The recipe before this lesson, so it can be undone.
    var before: Before? = nil

    struct Before: Codable, Hashable, Sendable {
        var ingredients: [Ingredient]
        var steps: [CookStep]
        var minutes: Int
    }
}

nonisolated enum Allergen: String, Codable, CaseIterable, Sendable {
    case nuts = "Nuts", shellfish = "Shellfish", fish = "Fish", dairy = "Dairy"
    case gluten = "Gluten", egg = "Egg", soy = "Soy", sesame = "Sesame"
    case celery = "Celery", mustard = "Mustard"
}

nonisolated enum Gear: String, Codable, CaseIterable, Sendable {
    case stove = "Stove", oven = "Oven", microwave = "Microwave"
    case airFryer = "Air fryer", riceCooker = "Rice cooker", blender = "Blender"
    static let usual: Set<Gear> = [.stove, .oven, .microwave, .blender]
}

nonisolated enum Feel: String, CaseIterable, Sendable {
    case salty = "Too salty", longer = "Needed longer", perfect = "Perfect"
}

nonisolated enum Engine {
    // MARK: Names

    /// Makes "Bunch of spring onions" and "spring onion" the same thing.
    static func key(_ name: String) -> String {
        var s = name.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
        for start in ["thumb of ", "bunch of ", "bag of ", "slices of ", "slice of ", "tin of ", "can of ", "fresh "] where s.hasPrefix(start) {
            s.removeFirst(start.count)
        }
        if s.hasSuffix("oes") { return String(s.dropLast(2)) }
        if s.hasSuffix("berries") { return String(s.dropLast(3)) + "y" }
        if s.hasSuffix("s"), !s.hasSuffix("ss"), !s.hasSuffix("us") { return String(s.dropLast()) }
        return s
    }

    static func capitalised(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }

    static func list(_ words: [String]) -> String {
        guard let last = words.last else { return "nobody" }
        return words.count == 1 ? last : words.dropLast().joined(separator: ", ") + " and " + last
    }

    // MARK: Amounts

    static func fraction(_ value: Double) -> String {
        var q = (value * 4).rounded() / 4
        if q == 0 { q = 0.25 }
        let whole = Int(q)
        let part = [0.25: "¼", 0.5: "½", 0.75: "¾"][q - Double(whole)] ?? ""
        return (whole > 0 || part.isEmpty ? String(whole) : "") + part
    }

    static func amount(_ value: Double?, _ unit: String, scale: Double, metric: Bool) -> String {
        guard let value else { return "" }
        var q = value * scale, unit = unit
        if metric {
            if unit == "oz" { q *= 28.35; unit = "g" }
            if unit == "lb" { q *= 453.6; unit = "g" }
        } else {
            if unit == "g" {
                return q >= 450 ? fraction(q / 453.6) + "\u{00a0}lb" : "\(max(1, Int((q / 28.35).rounded())))\u{00a0}oz"
            }
            if unit == "ml" {
                if q < 55 { return fraction(q / 14.8) + "\u{00a0}tbsp" }
                let cups = q / 240
                return fraction(cups) + (cups > 1.1 ? "\u{00a0}cups" : "\u{00a0}cup")
            }
        }
        if unit == "g" || unit == "ml" {
            let r = q >= 100 ? (q / 10).rounded() * 10 : max(q < 5 ? 1 : 5, q < 5 ? q.rounded() : (q / 5).rounded() * 5)
            if r >= 1000 {
                return (r / 1000).formatted(.number.precision(.fractionLength(0...2))) + (unit == "g" ? "\u{00a0}kg" : "\u{00a0}l")
            }
            return "\(Int(r))\u{00a0}\(unit)"
        }
        return fraction(q) + (unit.isEmpty ? "" : "\u{00a0}" + unit)
    }

    static func text(_ step: CookStep, _ ingredients: [Ingredient], scale: Double, metric: Bool) -> String {
        var out = step.text
        for (i, item) in ingredients.enumerated() {
            out = out.replacingOccurrences(of: "{\(i)}", with: amount(item.amount, item.unit, scale: scale, metric: metric))
        }
        return out.replacingOccurrences(of: #"\{\d+\}\s?"#, with: "", options: .regularExpression)
    }

    static func time(_ minutes: Int) -> String {
        if minutes < 90 { return "\(minutes) min" }
        let h = minutes / 60, m = minutes % 60
        return m == 0 ? "\(h) hours" : "\(h) h \(m) min"
    }

    static func clock(_ seconds: Int) -> String {
        let s = max(0, seconds)
        return s >= 3600
            ? String(format: "%d:%02d:%02d", s / 3600, s % 3600 / 60, s % 60)
            : String(format: "%d:%02d", s / 60, s % 60)
    }

    // MARK: Allergies

    /// Words that hide an allergen inside a safe food. Removed before looking.
    private static let decoys: [Allergen: [String]] = [
        .nuts: ["butternut", "nutmeg", "coconut", "doughnut", "donut", "water chestnut", "nutritional"],
        .dairy: ["coconut milk", "coconut cream", "coconut yoghurt", "coconut yogurt", "almond milk", "oat milk", "soy milk", "soya milk",
                 "rice milk", "peanut butter", "almond butter", "cashew butter", "nut butter", "cocoa butter", "butternut", "butter bean",
                 "butter lettuce", "cream of tartar", "creamed coconut", "dairy-free", "dairy free", "vegan butter", "vegan cheese"],
        .egg: ["eggplant", "egg-free", "egg free", "eggless"],
        .fish: ["shellfish"],
        .shellfish: ["oyster mushroom"],
        .gluten: ["gluten-free", "gluten free", "rice flour", "corn flour", "cornflour", "almond flour", "chickpea flour", "gram flour",
                  "coconut flour", "potato flour", "buckwheat", "rice noodle", "corn tortilla", "glass noodle"],
        .soy: [], .sesame: [], .celery: [], .mustard: []
    ]
    private static let signs: [Allergen: [String]] = [
        .nuts: ["nut", "almond", "cashew", "pecan", "pistachio", "praline", "marzipan", "satay", "macadamia", "frangipane",
                "pesto", "romesco", "nougat", "baklava", "amaretto", "gianduja", "nutella"],
        .shellfish: ["shellfish", "prawn", "shrimp", "crab", "lobster", "mussel", "clam", "oyster", "scallop", "squid", "octopus", "crayfish",
                     "langoustine", "cockle", "calamari", "whelk", "crawfish", "scampi", "krill", "cuttlefish", "belacan", "seafood", "crustacean", "mollusc", "mollusk", "laksa paste", "thai curry paste", "red curry paste", "green curry paste", "xo sauce"],
        .fish: ["fish", "salmon", "tuna", "cod", "haddock", "anchov", "trout", "mackerel", "sardine", "sea bass", "halibut", "tilapia",
                "worcestershire", "caesar", "dashi", "bonito", "seafood", "herring", "pilchard", "monkfish", "turbot", "pollock", "snapper", "swordfish",
               "plaice", "kipper", "whitebait", "caviar", "surimi", "puttanesca", "crab stick"],
        .dairy: ["milk", "butter", "cream", "cheese", "yoghurt", "yogurt", "parmesan", "mozzarella", "cheddar", "feta", "ricotta", "ghee",
                 "mascarpone", "paneer", "halloumi", "creme", "crème", "whey", "custard", "gruyere", "gruyère", "brie", "kefir", "pesto",
                "pecorino", "emmental", "gouda", "manchego", "burrata", "bechamel", "béchamel", "tzatziki", "stilton", "gorgonzola", "camembert", "labneh", "quark",
                "fromage", "casein", "lactose", "dairy"],
        .gluten: ["flour", "bread", "pasta", "spaghetti", "noodle", "couscous", "barley", "rye", "wheat", "semolina", "breadcrumb", "panko",
                  "tortilla", "pitta", "pita", "naan", "pastry", "macaroni", "penne", "linguine", "tagliatelle", "pappardelle", "fettuccine",
                  "lasagne", "lasagna", "orzo", "gnocchi", "bulgur", "seitan", "soy sauce", "soya sauce", "hoisin", "beer", "bun", "baguette",
                  "ciabatta", "crouton", "udon", "ramen", "cracker", "biscuit", "rigatoni", "fusilli", "malt",
                 "stock", "broth", "bouillon", "gravy", "sausage", "stuffing", "dough", "teriyaki", "oyster sauce", "vermicelli", "farro", "spelt", "worcestershire", "battered", "breaded"],
        .egg: ["egg", "mayonnaise", "mayo", "aioli", "meringue", "pappardelle", "tagliatelle", "brioche", "hollandaise", "albumen", "albumin", "custard", "nougat", "lemon curd", "batter"],
        .soy: ["soy", "tofu", "edamame", "miso", "tempeh", "tamari", "hoisin", "teriyaki", "natto", "okara", "bean curd", "textured vegetable protein"],
        .sesame: ["sesame", "tahini", "hummus", "houmous", "za'atar", "zaatar", "halva", "humus", "gomasio", "dukkah"],
        .celery: ["celery", "celeriac", "stock", "broth", "bouillon"],
        .mustard: ["mustard"]
    ]
    /// Short words that only count on their own, so "kale" isn't beer and "peeled" isn't eel.
    private static let wholeWords: [Allergen: Set<String>] = [
        .fish: ["eel", "eels", "roe", "sole", "bass", "bream", "hake", "dab", "coley"],
        .gluten: ["ale", "lager", "stout", "cake", "cakes"],
        .dairy: ["edam"]
    ]

    /// A helper for people, never a promise. Recipes from outside still need a person to confirm.
    static func allergens(in names: [String]) -> Set<Allergen> {
        var found: Set<Allergen> = []
        for name in names {
            for allergen in Allergen.allCases {
                var s = name.lowercased()
                for decoy in decoys[allergen] ?? [] { s = s.replacingOccurrences(of: decoy, with: " ") }
                if (signs[allergen] ?? []).contains(where: s.contains) { found.insert(allergen) }
                if let short = wholeWords[allergen], s.split(whereSeparator: { !$0.isLetter }).contains(where: { short.contains(String($0)) }) { found.insert(allergen) }
            }
        }
        return found
    }

    // MARK: Shelves

    static func aisle(for name: String) -> Aisle {
        let s = name.lowercased()
        func has(_ words: [String]) -> Bool { words.contains(where: s.contains) }
        if has(["washing", "liquid", "foil", "cling film", "bin bag", "trash bag", "kitchen roll", "paper towel", "toilet", "soap", "detergent", "sponge", "shampoo", "batteries", "baking paper"]) { return .other }
        if has(["coconut milk", "stock", "tinned", "canned", "chopped tomatoes", "paste", "powder", "dried", "sauce", "vinegar", "oil", "ground "]) { return .cupboard }
        if has(["chicken", "beef", "pork", "lamb", "salmon", "fish", "prawn", "shrimp", "mince", "bacon", "sausage", "turkey", "ham", "tuna", "cod", "clam", "mussel", "steak"]) { return .meat }
        if has(["milk", "cream", "yoghurt", "yogurt", "cheese", "butter", "egg", "tofu", "juice", "feta", "mozzarella", "parmesan"]) && !has(["butternut", "peanut butter", "butter bean", "eggplant"]) { return .fridge }
        if has(["onion", "garlic", "tomato", "potato", "carrot", "pepper", "spinach", "lettuce", "cabbage", "lemon", "lime", "ginger", "parsley",
                "coriander", "basil", "mint", "cucumber", "courgette", "zucchini", "aubergine", "eggplant", "squash", "mushroom", "broccoli",
                "cauliflower", "kale", "bean sprout", "green bean", "avocado", "apple", "banana", "orange", "berry", "berries", "chilli", "leek",
                "celery", "beetroot", "pak choi", "herb", "salad", "pea", "fennel", "radish"]) && !has(["black pepper", "peanut", "chickpea", "white pepper", "peppercorn"]) { return .produce }
        return .cupboard
    }

    static func isStaple(_ name: String) -> Bool {
        let s = key(name)
        return ["salt", "pepper", "black pepper", "water", "oil", "olive oil", "vegetable oil", "sunflower oil", "garlic", "garlic clove",
                "clove garlic", "onion", "rice", "sugar", "flour", "plain flour", "soy sauce", "stock", "vinegar"].contains(s)
    }

    // MARK: Learning

    struct Lesson: Equatable {
        var ingredients: [Ingredient]
        var steps: [CookStep]
        var addedMinutes = 0
        /// What the person is told will change.
        var said: String
    }

    static func learn(_ feel: Set<Feel>, _ ingredients: [Ingredient], _ steps: [CookStep], scale: Double = 1, metric: Bool = true) -> Lesson {
        var out = Lesson(ingredients: ingredients, steps: steps, said: "")
        if feel.contains(.perfect) { out.said = "Lovely. Nothing changes."; return out }
        var lines: [String] = []
        if feel.contains(.salty) {
            let salty = ["fish sauce", "soy sauce", "salt", "stock cube", "miso"]
            if let i = ingredients.firstIndex(where: { item in salty.contains { key(item.name).hasPrefix($0) } }), let old = ingredients[i].amount {
                let new = old >= 1 ? max(0.5, ((old * 0.7) * 4).rounded(.down) / 4) : old * 0.7
                out.ingredients[i].previous = old
                out.ingredients[i].amount = new
                lines.append("\(amount(new, ingredients[i].unit, scale: scale, metric: metric)) \(ingredients[i].name) next time, not \(amount(old, ingredients[i].unit, scale: scale, metric: metric)).")
            } else {
                lines.append("Go easy on the salt next time.")
            }
        }
        if feel.contains(.longer), let i = steps.indices.max(by: { (steps[$0].minutes ?? 0) < (steps[$1].minutes ?? 0) }), let old = steps[i].minutes {
            let extra = max(2, Int((Double(old) * 0.15).rounded()))
            out.steps[i].minutes = old + extra
            out.addedMinutes = extra
            lines.append("\(time(old + extra)) on the longest step, not \(time(old)).")
        }
        out.said = lines.joined(separator: " ")
        return out
    }

    // MARK: Reading written recipes

    /// Turns "1 1/2 cups plain flour, sifted" into an ingredient.
    static func ingredient(from line: String) -> Ingredient? {
        var s = line.replacingOccurrences(of: "\u{00a0}", with: " ").trimmingCharacters(in: CharacterSet(charactersIn: " \t\n•-*▢☐"))
        for (mark, plain) in ["½": " 1/2", "¼": " 1/4", "¾": " 3/4", "⅓": " 1/3", "⅔": " 2/3", "⅛": " 1/8"] { s = s.replacingOccurrences(of: mark, with: plain) }
        s = s.trimmingCharacters(in: .whitespaces)
        guard !s.isEmpty else { return nil }

        var amount: Double?
        if let m = s.firstMatch(of: /^(\d+)\s+(\d+)\/(\d+)\s*/), let a = Double(m.1), let b = Double(m.2), let c = Double(m.3), c > 0 {
            amount = a + b / c; s.removeSubrange(m.range)
        } else if let m = s.firstMatch(of: /^(\d+)\/(\d+)\s*/), let b = Double(m.1), let c = Double(m.2), c > 0 {
            amount = b / c; s.removeSubrange(m.range)
        } else if let m = s.firstMatch(of: /^(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\s*/) {
            amount = Double(m.1.replacingOccurrences(of: ",", with: ".")); s.removeSubrange(m.range)
        }

        var unit = ""
        if amount != nil {
            let units: [String: (String, Double)] = [
                "g": ("g", 1), "gram": ("g", 1), "grams": ("g", 1), "kg": ("g", 1000), "ml": ("ml", 1), "l": ("ml", 1000), "litre": ("ml", 1000), "litres": ("ml", 1000),
                "tbsp": ("tbsp", 1), "tbsps": ("tbsp", 1), "tablespoon": ("tbsp", 1), "tablespoons": ("tbsp", 1),
                "tsp": ("tsp", 1), "tsps": ("tsp", 1), "teaspoon": ("tsp", 1), "teaspoons": ("tsp", 1),
                "cup": ("cup", 1), "cups": ("cup", 1), "oz": ("oz", 1), "ounce": ("oz", 1), "ounces": ("oz", 1), "lb": ("lb", 1), "lbs": ("lb", 1), "pound": ("lb", 1), "pounds": ("lb", 1)
            ]
            if let m = s.firstMatch(of: /^([A-Za-z]+)\.?(?:\s+|$)/), let hit = units[m.1.lowercased()] {
                unit = hit.0; amount = amount! * hit.1; s.removeSubrange(m.range)
            }
        }
        if s.lowercased().hasPrefix("of ") { s.removeFirst(3) }
        s = s.replacingOccurrences(of: #"\s*\([^)]*\)"#, with: "", options: .regularExpression)
        let name = (s.split(separator: ",").first.map(String.init) ?? s).trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { return nil }
        return Ingredient(amount: amount, unit: unit, name: name.lowercased(), aisle: aisle(for: name), staple: isStaple(name))
    }

    /// Finds "simmer for 20 minutes" so the step gets a timer.
    static func minutes(in text: String) -> Int? {
        if let m = text.lowercased().firstMatch(of: /(\d+)(?:\s*(?:-|–|to)\s*(\d+))?\s*(hours?|hrs?|minutes?|mins?)\b/), let n = Int(m.1) {
            return m.3.hasPrefix("h") ? n * 60 : n
        }
        return nil
    }

    /// Reads "PT1H30M" from recipe websites.
    static func duration(_ iso: String) -> Int? {
        guard let m = iso.uppercased().firstMatch(of: /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/) else { return nil }
        let total = (m.1.flatMap { Int($0) } ?? 0) * 1440 + (m.2.flatMap { Int($0) } ?? 0) * 60 + (m.3.flatMap { Int($0) } ?? 0)
        return total > 0 ? total : nil
    }
}
