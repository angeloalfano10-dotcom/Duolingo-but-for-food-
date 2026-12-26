import Foundation
import SwiftData

// Everything stays on this iPhone. Every value has a default so iCloud sync can be switched on later.

@Model final class Recipe {
    var id = UUID()
    var name = ""
    var minutes = 30
    var servings = 3
    var source = ""
    var link: URL?
    /// Picture that ships with the app.
    var art: String?
    var shopNote = ""
    @Attribute(.externalStorage) var photo: Data?
    var saved = false
    var starter = false
    /// False until a person has looked at the allergens of a recipe that came from outside.
    var allergensChecked = true
    var created = Date.now
    private var allergenNames: [String] = []
    private var gearData = Data()
    private var ingredientData = Data()
    private var stepData = Data()
    private var noteData = Data()

    init(name: String, minutes: Int, servings: Int, source: String, ingredients: [Ingredient], steps: [CookStep], allergens: Set<Allergen>, gear: [[Gear]] = [[.stove]]) {
        self.name = name
        self.minutes = minutes
        self.servings = servings
        self.source = source
        self.ingredients = ingredients
        self.steps = steps
        self.allergens = allergens
        self.gear = gear
    }

    var allergens: Set<Allergen> {
        get { Set(allergenNames.compactMap(Allergen.init)) }
        set { allergenNames = newValue.map(\.rawValue).sorted() }
    }
    /// Every inner list is a choice: any one of them will do.
    var gear: [[Gear]] {
        get { Self.read(gearData) }
        set { gearData = Self.write(newValue) }
    }
    var ingredients: [Ingredient] {
        get { Self.read(ingredientData) }
        set { ingredientData = Self.write(newValue) }
    }
    var steps: [CookStep] {
        get { Self.read(stepData) }
        set { stepData = Self.write(newValue) }
    }
    var notes: [RecipeNote] {
        get { Self.read(noteData) }
        set { noteData = Self.write(newValue) }
    }

    private static func read<T: Decodable>(_ data: Data) -> [T] { (try? JSONDecoder().decode([T].self, from: data)) ?? [] }
    private static func write<T: Encodable>(_ value: [T]) -> Data { (try? JSONEncoder().encode(value)) ?? Data() }
}

@Model final class Dishlist {
    var id = UUID()
    var name = ""
    var recipeIDs: [UUID] = []
    var created = Date.now
    init(name: String, recipeIDs: [UUID] = []) { self.name = name; self.recipeIDs = recipeIDs }
}

@Model final class Person {
    var id = UUID()
    var name = ""
    var isYou = false
    var eating = true
    var created = Date.now
    var dislikes: [String] = []
    private var allergyNames: [String] = []
    init(name: String, isYou: Bool = false) { self.name = name; self.isYou = isYou }
    var allergies: Set<Allergen> {
        get { Set(allergyNames.compactMap(Allergen.init)) }
        set { allergyNames = newValue.map(\.rawValue).sorted() }
    }
}

@Model final class KitchenItem {
    var id = UUID()
    var name = ""
    /// Nil for things that keep.
    var useBy: Date?
    var gone = false
    var added = Date.now
    init(name: String, useBy: Date?) { self.name = name; self.useBy = useBy }
}

@Model final class ShopItem {
    var id = UUID()
    var name = ""
    var amount = ""
    var aisleName = Aisle.other.rawValue
    var done = false
    var added = Date.now
    init(name: String, amount: String, aisle: Aisle) { self.name = name; self.amount = amount; self.aisleName = aisle.rawValue }
    var aisle: Aisle { Aisle(rawValue: aisleName) ?? .other }
}

@Model final class CookLog {
    var id = UUID()
    var recipeID = UUID()
    var recipeName = ""
    var date = Date.now
    var note = ""
    @Attribute(.externalStorage) var photo: Data?
    private var ratingData = Data()
    init(recipeID: UUID, recipeName: String, date: Date = .now) { self.recipeID = recipeID; self.recipeName = recipeName; self.date = date }
    /// Name to plates out of five.
    var ratings: [String: Int] {
        get { (try? JSONDecoder().decode([String: Int].self, from: ratingData)) ?? [:] }
        set { ratingData = (try? JSONEncoder().encode(newValue)) ?? Data() }
    }
}

@Model final class PlannedDinner {
    var id = UUID()
    var recipeID = UUID()
    var date = Date.now
    init(recipeID: UUID, date: Date) { self.recipeID = recipeID; self.date = date }
}
