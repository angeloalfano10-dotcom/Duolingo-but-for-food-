import Foundation

/// Bits of theory, offered when they're useful. No lessons and no points.
enum Basics {
    struct Idea: Identifiable {
        var id: String { title }
        let title: String
        let why: String
        /// Words in a step that make this worth saying.
        let cues: [String]
    }

    static let all = [
        Idea(title: "Why onions go slowly", why: "Gentle heat turns their sharpness into sweetness. Rush them and they scorch before that happens.", cues: ["onion"]),
        Idea(title: "Why spices go in oil", why: "Much of their flavour only dissolves in fat, so a minute in oil does more than boiling them.", cues: ["curry paste", "curry powder", "laksa paste"]),
        Idea(title: "Why pasta water is salted", why: "Pasta only takes on salt while it cooks. Sauce added later can't get it inside.", cues: ["salted water"]),
        Idea(title: "Why you brown the meat", why: "A dark crust is where the deep, savoury taste comes from. Crowd the pan and it steams instead.", cues: ["brown it", "catch a little colour"]),
        Idea(title: "Why chicken skin is dried", why: "Water has to boil off before skin can crisp.", cues: ["dry the chicken"]),
        Idea(title: "Why you simmer, not boil", why: "A hard boil tightens meat and can split a creamy sauce. Small, lazy bubbles are enough.", cues: ["simmer"]),
        Idea(title: "Why acid goes last", why: "A squeeze of lemon or lime at the end stays bright. Cooked for long, it goes flat.", cues: ["limes", "lemon juice"]),
        Idea(title: "Why roasting needs space", why: "Crowded vegetables sit in their own steam. Space lets the edges brown.", cues: ["roast"]),
        Idea(title: "Why the noodles are soaked, not boiled", why: "Rice noodles keep cooking in the hot broth, so start them firm.", cues: ["soak the noodles"])
    ]

    static func idea(for step: String) -> Idea? {
        let s = step.lowercased()
        return all.first { $0.cues.contains(where: s.contains) }
    }
}
