// Runs the app's own server code against a real copy of the server.
import Foundation

final class MemoryVault: CloudVault, @unchecked Sendable {
    var saved: CloudSession?
    func load() -> CloudSession? { saved }
    func save(_ s: CloudSession?) { saved = s }
}

func check(_ ok: Bool, _ what: String) {
    print(ok ? "ok   \(what)" : "FAIL \(what)")
    if !ok { exit(1) }
}

let env = ProcessInfo.processInfo.environment
let url = URL(string: env["API_URL"]!)!, key = env["ANON_KEY"]!
let vault = MemoryVault()
let cloud = Cloud(base: url, publicKey: key, vault: vault)

try await cloud.signInAsGuest()
check(vault.saved != nil, "signs in as a guest")
let home = try await cloud.household()
let again = try await cloud.household()
check(home == again, "makes one household and reuses it")

let mutation = UUID()
let first = try await cloud.addItem(household: home, name: "Limes", quantity: 2, mutation: mutation)
let retry = try await cloud.addItem(household: home, name: "Limes", quantity: 2, mutation: mutation)
check(first == retry, "a retried add isn't added twice")
var list = try await cloud.shoppingList(household: home)
check(list.count == 1 && list[0].name == "Limes" && !list[0].ticked, "reads the shopping list")
try await cloud.tick(item: list[0].id, true)
list = try await cloud.shoppingList(household: home)
check(list[0].ticked, "ticks an item")

let imported = try await cloud.importRecipe(household: home, text: "Peanut noodles\nServes 2\n\nIngredients\n200 g noodles\n3 tbsp peanut butter\n1 tbsp soy sauce\n\nMethod\n1. Boil the noodles for 6 minutes.\n2. Toss with the sauce.")
check(!imported.dishId.isEmpty && imported.draft.ingredients.count == 3 && imported.draft.steps.count == 2, "imports a pasted recipe")

let other = Cloud(base: url, publicKey: key, vault: MemoryVault())
try await other.signInAsGuest()
do { _ = try await other.shoppingList(household: home); check(false, "a stranger can't read your list") }
catch { check(true, "a stranger can't read your list") }

let old = vault.saved!.access
vault.saved!.expires = Date()
let reopened = Cloud(base: url, publicKey: key, vault: vault)
_ = try await reopened.household()
check(vault.saved!.access != old, "renews an expired sign-in")

try await reopened.deleteAccount()
check(vault.saved == nil, "deletes the account")

