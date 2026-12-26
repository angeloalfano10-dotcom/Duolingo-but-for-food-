import Foundation
import SwiftData
import Testing
@testable import Butterthumb

@MainActor struct EngineTests {
    @Test(arguments: [("Bunch of spring onions", "spring onion"), ("Tomatoes", "tomato"), ("berries", "berry"), ("limes", "lime"), ("asparagus", "asparagus"), ("Thumb of ginger", "ginger")])
    func sameName(_ a: String, _ b: String) { #expect(Engine.key(a) == b) }

    @Test func amounts() {
        #expect(Engine.amount(600, "g", scale: 1, metric: true) == "600\u{a0}g")
        #expect(Engine.amount(600, "g", scale: 2, metric: true) == "1.2\u{a0}kg")
        #expect(Engine.amount(1.5, "tbsp", scale: 1, metric: true) == "1½\u{a0}tbsp")
        #expect(Engine.amount(400, "ml", scale: 1, metric: false) == "1¾\u{a0}cups")
        #expect(Engine.amount(3, "", scale: 1.0 / 3, metric: true) == "1")
        #expect(Engine.amount(nil, "g", scale: 1, metric: true) == "")
    }

    @Test func findsAllergens() {
        #expect(Engine.allergens(in: ["400 g pappardelle"]) == [.gluten, .egg])
        #expect(Engine.allergens(in: ["peanut butter"]) == [.nuts])
        #expect(Engine.allergens(in: ["coconut milk", "butternut squash", "eggplant", "nutmeg"]).isEmpty)
        #expect(Engine.allergens(in: ["fish sauce"]) == [.fish])
        #expect(Engine.allergens(in: ["shellfish stock"]) == [.shellfish, .gluten, .celery])
        #expect(Engine.allergens(in: ["soy sauce"]) == [.soy, .gluten])
        #expect(Engine.allergens(in: ["green pesto"]) == [.nuts, .dairy])
        #expect(Engine.allergens(in: ["pork sausages"]) == [.gluten])
        #expect(Engine.allergens(in: ["vegetable stock"]) == [.gluten, .celery])
        #expect(Engine.allergens(in: ["kale", "peeled potatoes", "casserole beef"]).isEmpty)
    }

    @Test func readsIngredients() throws {
        let a = try #require(Engine.ingredient(from: "1 1/2 cups plain flour, sifted"))
        #expect(a.amount == 1.5 && a.unit == "cup" && a.name == "plain flour")
        let b = try #require(Engine.ingredient(from: "½ tsp salt"))
        #expect(b.amount == 0.5 && b.unit == "tsp")
        let c = try #require(Engine.ingredient(from: "1kg potatoes"))
        #expect(c.amount == 1000 && c.unit == "g" && c.aisle == .produce)
        let d = try #require(Engine.ingredient(from: "2-3 large onions"))
        #expect(d.amount == 2 && d.name == "large onions")
        #expect(Engine.ingredient(from: "gochujang")?.amount == nil)
        #expect(Engine.ingredient(from: "  ") == nil)
    }

    @Test func readsTimes() {
        #expect(Engine.minutes(in: "Simmer for 20 minutes") == 20)
        #expect(Engine.minutes(in: "Roast 1 hour") == 60)
        #expect(Engine.minutes(in: "Stir well") == nil)
        #expect(Engine.duration("PT1H30M") == 90)
        #expect(Engine.duration("P0DT45M") == 45)
    }

    @Test func learns() throws {
        let salmon = try #require(Starters.make().first)
        let l = Engine.learn([.salty, .longer], salmon.ingredients, salmon.steps)
        #expect(l.ingredients[2].amount == 1 && l.ingredients[2].previous == 1.5)
        #expect(l.addedMinutes == 2 && l.steps[2].minutes == 14)
        #expect(Engine.learn([.perfect], salmon.ingredients, salmon.steps).ingredients == salmon.ingredients)
    }

    @Test func theShelfLoads() {
        #expect(DishLibrary.all.count == 500)
        for d in DishLibrary.all {
            let r = DishLibrary.recipe(from: d)
            #expect(!r.ingredients.isEmpty && !r.steps.isEmpty && r.link != nil && !r.allergensChecked, "\(d.name)")
        }
    }

    @Test func startersNameTheirAllergens() {
        for r in Starters.make() {
            let found = Engine.allergens(in: r.ingredients.map(\.name))
            #expect(found.isSubset(of: r.allergens), "\(r.name) is missing \(found.subtracting(r.allergens))")
        }
    }

    @Test func readsRecipePages() throws {
        let html = """
        <html><meta property="og:image" content="https://a.com/b.jpg"><script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["Recipe"],"name":"Dal &amp; rice","totalTime":"PT40M","recipeYield":["4","4 people"],
        "recipeIngredient":["250 g red lentils","1 onion","ghee"],"recipeInstructions":[{"@type":"HowToSection","itemListElement":[{"@type":"HowToStep","text":"Simmer for 25 minutes."}]},{"@type":"HowToStep","text":"Serve."}]}]}</script></html>
        """
        let d = try #require(Importer.structured(in: html)?.draft)
        #expect(d.name == "Dal & rice" && d.minutes == 40 && d.servings == 4)
        #expect(d.steps.map(\.minutes) == [25, nil])
        #expect(d.allergens == [.dairy])
        #expect(d.ingredients[2].guessed)
        #expect(Importer.meta("og:image", in: html) == "https://a.com/b.jpg")
        #expect(Importer.structured(in: "<html></html>") == nil)
    }

    @Test func readsLinks() {
        #expect(Importer.url(from: "example.com/dal")?.absoluteString == "https://example.com/dal")
        #expect(Importer.url(from: "file:///etc/passwd") == nil)
        #expect(Importer.url(from: "hello there") == nil)
    }
}

@MainActor struct StoreTests {
    let box: ModelContainer
    let store: Store
    init() throws {
        let schema = Schema([Recipe.self, Dishlist.self, Person.self, KitchenItem.self, ShopItem.self, CookLog.self, PlannedDinner.self] as [any PersistentModel.Type])
        box = try ModelContainer(for: schema, configurations: ModelConfiguration(UUID().uuidString, schema: schema, isStoredInMemoryOnly: true))
        store = Store(container: box, defaults: UserDefaults(suiteName: UUID().uuidString)!)
    }
    private func recipe(_ name: String) throws -> Recipe { try #require(store.recipes.first { $0.name == name }) }

    @Test func startsReady() { #expect(store.recipes.count == 14 && store.people.count == 1 && store.deck.count == 14 && store.tonight != nil) }

    @Test func allergiesAreNeverSuggested() throws {
        for a in Allergen.allCases {
            store.toggle(a, for: store.you)
            #expect(store.deck.compactMap(store.recipe).allSatisfy { !$0.allergens.contains(a) })
            #expect(store.bestDinners(from: []).list.allSatisfy { !$0.allergens.contains(a) })
        }
        #expect(store.bestDinners(from: store.recipes).list.map(\.name) == ["Roast chicken"])
    }

    @Test func uncheckedRecipesStayAwayFromAllergies() throws {
        let r = Recipe(name: "Mystery", minutes: 10, servings: 2, source: "", ingredients: [], steps: [], allergens: [])
        r.allergensChecked = false
        store.add(r)
        #expect(store.deck.contains(r.id))
        store.toggle(.nuts, for: store.you)
        #expect(!store.deck.contains(r.id) && store.needsCheck(r))
    }

    @Test func gearAndTimeFilter() throws {
        store.gear = [.microwave]
        #expect(store.deck.isEmpty)
        store.gear = Gear.usual
        store.maxMinutes = 30
        #expect(store.deck.compactMap(store.recipe).allSatisfy { $0.minutes <= 30 } && !store.deck.isEmpty)
    }

    @Test func shoppingFillsTheKitchen() throws {
        let r = try recipe("Salmon curry")
        let need = store.missing(r).count
        #expect(store.shopFor(r, servings: 2) == need && store.shopFor(r, servings: 2) == 0)
        store.shop.forEach { $0.done = true }
        store.putAway()
        #expect(store.shop.isEmpty && store.missing(r).isEmpty)
    }

    @Test func finishingRemembers() throws {
        let r = try recipe("Salmon curry")
        store.stock("Limes", days: 5); store.commit()
        store.finish(r, ratings: ["You": 5], feel: [.salty], note: "", photo: nil, learn: true)
        #expect(store.timesMade(r) == 1 && store.rating(r) == 5 && r.saved && r.notes.count == 1 && r.ingredients[2].amount == 1)
        #expect(!store.has("limes") && store.tonight != r.id)
        #expect(Engine.aisle(for: "Washing up liquid") == .other)
        #expect(store.learnedDishes == [r.id])
    }

    @Test func dishlistsAndPlans() throws {
        let r = try recipe("Borscht")
        let l = try #require(store.newList("Winter", with: r))
        #expect(r.saved && l.recipeIDs == [r.id] && store.newList("  ") == nil)
        store.plan(r, on: .now); store.plan(r, on: .now)
        #expect(store.plans.count == 1 && store.deck.first == r.id)
        store.setSaved(r, false)
        #expect(l.recipeIDs.isEmpty)
    }

    @Test func eraseStartsAgain() { store.addPerson("Sam"); store.eraseEverything(); #expect(store.recipes.count == 14 && store.people.count == 1 && store.logs.isEmpty) }
}


@MainActor struct KitchenTests {
    let map = KitchenMap.shared

    @Test func ingredientsFindTheirModel() {
        #expect(map.asset(for: "2 tbsp olive oil") == "olive_oil")
        #expect(map.asset(for: "300ml chicken stock") == "stock")
        #expect(map.asset(for: "2 cloves garlic, crushed") == "garlic")
        #expect(map.asset(for: "1 red pepper, sliced") == "pepper")
        #expect(map.asset(for: "salt and freshly ground black pepper") == "black_pepper")
        #expect(map.asset(for: "4 chicken thighs") == "drumstick")
    }

    @Test func nearlyEveryLineOnTheShelfHasAModel() {
        let lines = DishLibrary.all.flatMap(\.lines)
        let missed = lines.filter { map.asset(for: $0) == nil }
        #expect(Double(missed.count) / Double(max(1, lines.count)) < 0.01)
    }

    @Test func everyModelShipsInTheApp() {
        let missing = map.names.filter { Bundle.main.url(forResource: $0, withExtension: "usdz") == nil }
        #expect(map.names.count > 150 && missing.isEmpty, "\(missing)")
    }

    @Test func stepsBecomeMovements() {
        #expect(Move.read("Heat the oil and fry the onion").move.motion == .sear)
        #expect(Move.read("Finely chop the parsley").vessel == .board)
        #expect(Move.read("Whisk the eggs in a large bowl").vessel == .bowl)
        #expect(Move.read("Simmering gently for 20 minutes").move.motion == .simmer)
        #expect(Move.read("Bake for 25 minutes").vessel == .oven)
    }

    @Test func dishesFinishTogether() {
        let plan = DinnerPlan.line(up: [.init(name: "Rice", steps: [("Boil", 15)]), .init(name: "Stew", steps: [("Brown", 10), ("Simmer", 40)])])
        #expect(plan.total == 50 && plan.jobs.first?.dish == "Stew")
        #expect(plan.jobs.first { $0.dish == "Rice" }?.at == 35)
    }

    @Test func voiceHearsTheLastThingSaid() {
        #expect(HandsFree.command(in: "okay next") == .next)
        #expect(HandsFree.command(in: "how long left") == .howLong)
        #expect(HandsFree.command(in: "next to the hob") == nil)
    }
}
