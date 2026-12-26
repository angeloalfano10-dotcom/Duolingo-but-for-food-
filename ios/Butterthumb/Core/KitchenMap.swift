import Foundation

/// Which 3D model shows each ingredient, and how it behaves once it's in a pan.
/// The table is written by design/kitchen3d/map.py, which also checks it against every recipe.
nonisolated struct KitchenMap: Sendable {
    nonisolated enum Look: String, Sendable { case bits, whole, liquid, powder, leaves }

    static let shared = KitchenMap()
    private let words: [String: String]
    private let assets: [String: [String]]

    private init() {
        struct File: Decodable { var words: [String: String]; var assets: [String: [String]] }
        let file = Bundle.main.url(forResource: "kitchen-map", withExtension: "json").flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(File.self, from: $0) }
        words = file?.words ?? [:]
        assets = file?.assets ?? [:]
    }

    var names: [String] { Array(assets.keys) }
    func look(_ asset: String) -> Look { assets[asset].flatMap { Look(rawValue: $0[0]) } ?? .whole }
    func colour(_ asset: String) -> UInt32 { assets[asset].flatMap { UInt32($0[1], radix: 16) } ?? 0xC9A06A }

    static func one(_ w: String) -> String {
        if w.count > 4, w.hasSuffix("ies") { return w.dropLast(3) + "y" }
        if w.count > 4, w.hasSuffix("oes") || w.hasSuffix("ches") || w.hasSuffix("shes") { return String(w.dropLast(2)) }
        if w.count > 3, w.hasSuffix("s"), !w.hasSuffix("ss"), !w.hasSuffix("us") { return String(w.dropLast()) }
        return w
    }
    static func split(_ text: String) -> [String] { text.lowercased().split { !($0.isLetter || $0 == "-" || $0 == "’") }.map { one(String($0)) } }

    /// The name that ends last in the line wins, then the longest one.
    func asset(for line: String) -> String? {
        let low = line.lowercased().replacing(/\([^)]*\)/, with: " ")
        let first = low.split(separator: #/,|;| - |–| for | to serve| plus | such as | or /#, maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? low
        for part in [first, low] {
            let w = Self.split(part)
            var best: (end: Int, length: Int, asset: String)?
            for n in stride(from: 5, through: 1, by: -1) where w.count >= n {
                for i in 0...(w.count - n) {
                    guard let a = words[w[i..<i + n].joined(separator: " ")] else { continue }
                    if best == nil || (i + n, n) > (best!.end, best!.length) { best = (i + n, n, a) }
                }
            }
            if let best { return best.asset }
        }
        return nil
    }

    /// The models a step is talking about, in the order it mentions them.
    func mentioned(in step: String, from ingredients: [String]) -> [String] {
        let w = Self.split(step), said = Set(w)
        var found: [(at: Int, asset: String)] = []
        for (n, name) in ingredients.enumerated() {
            guard let a = asset(for: name) else { continue }
            let byNumber = step.contains("{\(n)}")
            // Its last word is enough: a step says "the stock", not "250ml vegetable stock".
            let keys = Self.split(name).filter { words[$0] == a }
            let hit = keys.first(where: said.contains) ?? (said.contains(Self.one(a)) ? Self.one(a) : nil)
            if byNumber || hit != nil, !found.contains(where: { $0.asset == a }) { found.append((hit.flatMap { w.firstIndex(of: $0) } ?? w.count + n, a)) }
        }
        return found.sorted { $0.at < $1.at }.map(\.asset)
    }
}

/// One thing a cook does, and how to show it.
nonisolated struct Move: Equatable, Sendable {
    nonisolated enum Vessel: String, Sendable { case board, pan, pot, bowl, tray, plate, oven, blender, sieve, fridge, tin, scales, mortar }
    nonisolated enum Motion: String, Sendable { case chop, grate, peel, press, stir, whisk, fold, knead, roll, pour, sprinkle, spread, toss, flip, simmer, sear, heat, bake, chill, rest, blend, drain, pipe, serve, weigh }

    let name: String
    let vessel: Vessel
    /// The model of the utensil, if one is held.
    let tool: String?
    let motion: Motion
    private let verbs: [String]

    private init(_ name: String, _ vessel: Vessel, _ tool: String?, _ motion: Motion, _ verbs: String) {
        self.name = name; self.vessel = vessel; self.tool = tool; self.motion = motion; self.verbs = verbs.split(separator: " ").map(String.init)
    }

    static let all: [Move] = [
        Move("Chop", .board, "knife", .chop, "chop dice slice mince cut trim halve quarter shred carve core deseed score julienne segment stone"),
        Move("Grate", .board, "grater", .grate, "grate zest"),
        Move("Peel", .board, "peeler", .peel, "peel shave hull"),
        Move("Crush", .board, "knife", .press, "crush bruise bash flatten crack"),
        Move("Grind", .mortar, nil, .press, "grind pound pestle"),
        Move("Mash", .bowl, "masher", .press, "mash squash squeeze press"),
        Move("Stir", .pan, "spoon", .stir, "stir mix combine coat incorporate dissolve soften deglaze reduce caramelise caramelize sweat"),
        Move("Whisk", .bowl, "whisk", .whisk, "whisk beat cream whip temper emulsify"),
        Move("Fold", .bowl, "spoon", .fold, "fold rub"),
        Move("Knead", .board, nil, .knead, "knead shape divide"),
        Move("Roll", .board, "rolling_pin", .roll, "roll"),
        Move("Pour", .pan, nil, .pour, "pour add drizzle transfer baste moisten"),
        Move("Season", .pan, nil, .sprinkle, "season sprinkle scatter dust sift garnish crumble"),
        Move("Spread", .tray, "brush", .spread, "spread brush glaze grease line marinade marinate"),
        Move("Pipe", .tray, "piping_bag", .pipe, "pipe decorate"),
        Move("Toss", .bowl, "tongs", .toss, "toss tumble turn"),
        Move("Flip", .pan, "tongs", .flip, "flip"),
        Move("Simmer", .pot, "spoon", .simmer, "simmer boil poach blanch bring cook braise stew"),
        Move("Steam", .pot, nil, .simmer, "steam"),
        Move("Fry", .pan, "tongs", .sear, "fry sear brown saute sauté griddle barbecue char crisp toast flambé flambe stir-fry"),
        Move("Heat", .pan, nil, .heat, "heat melt warm preheat"),
        Move("Bake", .oven, nil, .bake, "bake roast grill broil prove proof smoke"),
        Move("Chill", .fridge, nil, .chill, "chill freeze refrigerate"),
        Move("Rest", .plate, nil, .rest, "rest cool stand leave soak cure pickle set infuse cover wrap tie skewer keep store dry"),
        Move("Blend", .blender, nil, .blend, "blend blitz process purée puree whizz"),
        Move("Drain", .sieve, nil, .drain, "drain strain sieve rinse wash pass"),
        Move("Weigh", .scales, nil, .weigh, "weigh measure"),
        Move("Serve", .plate, nil, .serve, "serve arrange assemble enjoy eat")
    ]

    private static let byVerb: [String: Move] = Dictionary(all.flatMap { m in m.verbs.map { ($0, m) } }, uniquingKeysWith: { a, _ in a })

    /// "Stirring" and "stirred" are "stir".
    static func find(verb word: String) -> Move? {
        if let m = byVerb[word] { return m }
        for end in ["ing", "ed", "es", "s", "d"] where word.count > end.count + 2 && word.hasSuffix(end) {
            let stem = String(word.dropLast(end.count))
            if let m = byVerb[stem] ?? byVerb[stem + "e"] ?? byVerb[String(stem.dropLast())] { return m }
        }
        return nil
    }

    /// What happens in a step, first thing first. A named pan, pot or bowl wins over the usual one.
    static func read(_ step: String) -> (move: Move, vessel: Vessel) {
        let words = step.lowercased().split { !($0.isLetter || $0 == "-") }.map(String.init)
        // "Heat the oil" only says the pan is getting ready, so anything after it matters more.
        let found = words.compactMap(find)
        let move = found.first { $0.motion != .heat && $0.motion != .rest } ?? found.first ?? all[6]
        var vessel = move.vessel
        if [.stir, .pour, .sprinkle, .whisk, .fold, .toss, .press, .heat, .simmer].contains(move.motion) {
            let places: [(String, Vessel)] = [("bowl", .bowl), ("saucepan", .pot), ("casserole", .pot), ("pot", .pot), ("frying", .pan), ("pan", .pan), ("wok", .pan), ("tray", .tray), ("tin", .tin)]
            if let v = words.compactMap({ w in places.first { $0.0 == w }?.1 }).first { vessel = v }
        }
        return (move, vessel)
    }
}

/// Lines up several dishes so they're all ready at the same moment.
nonisolated enum DinnerPlan {
    nonisolated struct Dish: Sendable { var name: String; var steps: [(text: String, minutes: Int)] }
    nonisolated struct Job: Equatable, Sendable { var at: Int; var dish: String; var text: String; var minutes: Int }

    /// Minutes from the start. Every dish finishes together, and the longest one starts first.
    static func line(up dishes: [Dish]) -> (total: Int, jobs: [Job]) {
        let lengths = dishes.map { $0.steps.reduce(0) { $0 + max(1, $1.minutes) } }
        let total = lengths.max() ?? 0
        var jobs: [Job] = []
        for (d, length) in zip(dishes, lengths) {
            var at = total - length
            for s in d.steps { jobs.append(Job(at: at, dish: d.name, text: s.text, minutes: max(1, s.minutes))); at += max(1, s.minutes) }
        }
        return (total, jobs.enumerated().sorted { ($0.element.at, $0.offset) < ($1.element.at, $1.offset) }.map(\.element))
    }
}
