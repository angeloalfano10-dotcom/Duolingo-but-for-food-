import Foundation

/// The dinners that ship with the app. Amounts are for three people.
enum Starters {
    typealias I = Ingredient
    private static func i(_ q: Double, _ u: String, _ n: String, _ a: Aisle, staple: Bool = false) -> I { I(amount: q, unit: u, name: n, aisle: a, staple: staple) }
    private static func s(_ t: String, _ m: Int? = nil, _ w: String? = nil) -> CookStep { CookStep(text: t, minutes: m, meanwhile: w) }

    static func make() -> [Recipe] {
        func r(_ art: String, _ name: String, _ minutes: Int, _ allergens: Set<Allergen>, _ gear: [[Gear]], _ ing: [I], _ steps: [CookStep]) -> Recipe {
            let r = Recipe(name: name, minutes: minutes, servings: 3, source: "From Butterthumb", ingredients: ing, steps: steps, allergens: allergens, gear: gear)
            r.art = "dish-" + art
            r.starter = true
            return r
        }
        let stove: [[Gear]] = [[.stove]], roast: [[Gear]] = [[.oven, .airFryer]]
        return [
            r("salm", "Salmon curry", 35, [.fish, .shellfish], stove,
              [i(600, "g", "salmon", .meat), i(400, "ml", "coconut milk", .cupboard), i(1.5, "tbsp", "fish sauce", .cupboard), i(2, "tbsp", "red curry paste", .cupboard),
               i(3, "", "garlic cloves", .produce, staple: true), i(1, "", "thumb of ginger", .produce), i(2, "", "limes", .produce)],
              [s("Slice the ginger and garlic. No need to be neat."), s("Fry them with the curry paste in a splash of oil until you can smell them.", 2, "Keep them moving. Garlic burns fast."),
               s("Pour in {1} coconut milk and {2} fish sauce. Let it bubble.", 12, "Good time to cook the rice."), s("Lay the salmon in and spoon the sauce over.", 8, "It should flake when it's done."),
               s("Turn off the heat. Squeeze in the limes.")]),
            r("sea", "Clam pappardelle", 25, [.shellfish, .gluten, .egg], stove,
              [i(750, "g", "clams", .meat), i(300, "g", "pappardelle", .cupboard), i(250, "g", "cherry tomatoes", .produce), i(3, "", "garlic cloves", .produce, staple: true),
               i(100, "ml", "white wine", .cupboard), i(1, "", "bunch of parsley", .produce)],
              [s("Rinse the clams. Throw away any that stay open when tapped."), s("Boil the pappardelle in salted water.", 7, "Slice the garlic while you wait."),
               s("Soften the garlic in oil, then add the tomatoes and {4} white wine.", 4, "Let the tomatoes burst."), s("Add the clams, lid on, until they open.", 4, "Throw away any that stay shut."),
               s("Toss it all together with the parsley.")]),
            r("rain", "Avocado bowl", 30, [.sesame], roast,
              [i(400, "g", "sweet potato", .produce), i(400, "g", "chickpeas", .cupboard), i(2, "", "avocados", .produce), i(250, "g", "cherry tomatoes", .produce),
               i(150, "g", "red cabbage", .produce), i(3, "tbsp", "tahini", .cupboard)],
              [s("Cube the sweet potato, toss it in oil and salt, and roast it at 220°C.", 22, "Shred the cabbage and halve the tomatoes."), s("Drain the chickpeas and slice the avocados."),
               s("Loosen the tahini with a little water and salt."), s("Pile it all into bowls and pour the tahini over.")]),
            r("kat", "Chicken curry", 45, [.dairy], stove,
              [i(500, "g", "chicken thighs", .meat), i(240, "g", "rice", .cupboard, staple: true), i(400, "g", "chopped tomatoes", .cupboard), i(2, "", "onions", .produce, staple: true),
               i(150, "g", "yoghurt", .fridge), i(2, "tbsp", "curry powder", .cupboard)],
              [s("Slice the onions and cook them slowly in oil until they're properly golden.", 12, "Cut up the chicken, then wash your hands and the board."), s("Stir in {5} curry powder, then the chicken.", 5, "Let it catch a little colour."),
               s("Add the tomatoes and a pinch of salt. Simmer.", 20, "Good time to cook the rice."), s("Cut a piece of chicken to check it's cooked through."), s("Take it off the heat, then stir in the yoghurt.")]),
            r("ram", "Beef noodle soup", 150, [.gluten, .soy, .egg, .celery], stove,
              [i(500, "g", "beef shin", .meat), i(250, "g", "egg noodles", .cupboard), i(2, "", "pak choi", .produce), i(200, "g", "mushrooms", .produce),
               i(1000, "ml", "beef stock", .cupboard), i(3, "tbsp", "soy sauce", .cupboard, staple: true)],
              [s("Cut the beef into chunks and brown it well on every side.", 8, "Slice the mushrooms."), s("Add {4} stock and {5} soy sauce. Simmer gently, lid on.", 120, "Nothing to do. Go and sit down."),
               s("Add the mushrooms and pak choi.", 4, "Boil the noodles now."), s("Noodles in the bowl, soup over the top.")]),
            r("soup", "Squash soup", 45, [.dairy, .gluten, .celery], [[.oven, .airFryer], [.stove], [.blender]],
              [i(1000, "g", "squash", .produce), i(1, "", "onion", .produce, staple: true), i(750, "ml", "stock", .cupboard, staple: true), i(100, "ml", "cream", .fridge)],
              [s("Peel and cube the squash, toss it in oil and roast at 200°C until the edges brown.", 30, "Soften the onion in a big pan."), s("Add the squash and {2} stock to the onion.", 5, "Let it bubble together."),
               s("Blend until smooth, then stir in the cream.")]),
            r("thai", "Thai red curry", 30, [.shellfish, .fish], stove,
              [i(450, "g", "chicken breast", .meat), i(400, "ml", "coconut milk", .cupboard), i(2, "tbsp", "red curry paste", .cupboard), i(200, "g", "green beans", .produce),
               i(240, "g", "rice", .cupboard, staple: true)],
              [s("Slice the chicken, wash your hands and the board, then fry {2} curry paste until it smells amazing.", 2, "Keep it moving."), s("Add {1} coconut milk and the chicken.", 12, "Good time to cook the rice."),
               s("Add the green beans for the last bit.", 4, "They should still have some bite."), s("Cut a piece of chicken to check it's cooked, then pile it over the rice.")]),
            r("cash", "Cashew curry", 35, [.nuts], stove,
              [i(150, "g", "cashews", .cupboard), i(400, "ml", "coconut milk", .cupboard), i(400, "g", "sweet potato", .produce), i(200, "g", "kale", .produce), i(2, "tbsp", "curry powder", .cupboard)],
              [s("Toast the cashews in a dry pan.", 3, "Cube the sweet potato, quite small."), s("Add {4} curry powder, the sweet potato and {1} coconut milk. Lid on.", 18, "Strip the kale from its stalks."),
               s("Stir in the kale until it wilts.", 3, "Taste it for salt.")]),
            r("salad", "Salmon bowl", 25, [.fish, .egg, .soy], [[.stove, .airFryer], [.stove, .microwave]],
              [i(400, "g", "salmon", .meat), i(3, "", "eggs", .fridge), i(150, "g", "edamame", .produce), i(200, "g", "sweetcorn", .cupboard), i(200, "g", "cherry tomatoes", .produce)],
              [s("Cube the salmon and cook it until crisp outside.", 7, "Halve the tomatoes."), s("Boil the eggs.", 8, "Warm the edamame and sweetcorn."), s("Pile everything into bowls.")]),
            r("chil", "Borscht", 80, [.dairy], stove,
              [i(400, "g", "beetroot", .produce), i(300, "g", "stewing beef", .meat), i(250, "g", "cabbage", .produce), i(2, "", "potatoes", .produce), i(100, "g", "soured cream", .fridge)],
              [s("Simmer the beef in plenty of salted water, lid on.", 45, "Grate the beetroot. Wear an apron."), s("Cube the potatoes. Add them with the beetroot and cabbage.", 25, "Taste it for salt and vinegar."),
               s("Serve with a big spoon of soured cream.")]),
            r("laks", "Peanut laksa", 35, [.nuts, .shellfish, .fish], stove,
              [i(250, "g", "rice noodles", .cupboard), i(300, "g", "prawns", .meat), i(400, "ml", "coconut milk", .cupboard), i(3, "tbsp", "laksa paste", .cupboard), i(50, "g", "peanuts", .cupboard)],
              [s("Fry {3} laksa paste for a minute.", 1, "Soak the noodles as the packet says."), s("Add {2} coconut milk and a splash of water. Simmer.", 10, "Crush the peanuts."),
               s("Add the prawns until they're pink all the way through.", 3, "Drain the noodles."), s("Noodles in, soup over, peanuts on top.")]),
            r("tom", "Tomato soup", 30, [.dairy, .gluten], [[.stove], [.blender]],
              [i(800, "g", "chopped tomatoes", .cupboard), i(1, "", "onion", .produce, staple: true), i(80, "ml", "cream", .fridge), i(3, "", "slices of bread", .cupboard), i(1, "", "bag of spinach", .produce)],
              [s("Chop the onion and soften it slowly in oil.", 10, "Cube the bread."), s("Add the tomatoes and simmer.", 15, "Fry the bread in butter until crisp."), s("Blend, then stir in the cream."),
               s("Top with the spinach and croutons.")]),
            r("spag", "Prawn spaghetti", 22, [.shellfish, .gluten], stove,
              [i(300, "g", "spaghetti", .cupboard), i(300, "g", "prawns", .meat), i(250, "g", "cherry tomatoes", .produce), i(3, "", "garlic cloves", .produce, staple: true), i(1, "", "bunch of parsley", .produce)],
              [s("Boil the spaghetti in salted water.", 9, "Slice the garlic and halve the tomatoes."), s("Fry the prawns in oil until pink all the way through, then add the garlic.", 3, "Don't walk away."),
               s("Add the tomatoes, then toss in the spaghetti and parsley.")]),
            r("chick", "Roast chicken", 100, [], [[.oven]],
              [i(1600, "g", "whole chicken", .meat), i(1.5, "tsp", "salt", .cupboard, staple: true), i(5, "", "garlic cloves", .produce, staple: true), i(2, "tbsp", "olive oil", .cupboard, staple: true),
               i(1, "", "lemon", .produce)],
              [s("Dry the chicken well. Dry skin goes crisp. Wash your hands afterwards."), s("Rub in {3} oil and {1} salt. Lemon and garlic go inside."), s("Roast at 200°C until the thickest part reaches 74°C.", 80, "Good time to do the potatoes."),
               s("Let it rest before you carve.", 10, "Make gravy in the pan.")])
        ]
    }

    /// Things most kitchens have, so the first answer isn't "you have nothing".
    static let basics = ["Rice", "Onions", "Garlic cloves", "Olive oil", "Salt", "Stock", "Soy sauce", "Chopped tomatoes", "Bread", "Curry powder", "Chickpeas"]
}
