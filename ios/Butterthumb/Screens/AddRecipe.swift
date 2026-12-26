import SwiftUI

struct AddRecipe: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    enum Mode { case start, scan, write, reading, check }
    @State private var mode: Mode = .start
    @State private var link = ""
    @State private var words = ""
    @State private var problem: String?
    @State private var draft = DraftRecipe()
    @State private var job: Task<Void, Never>?

    var body: some View {
        Group {
            if mode == .check { RecipeEditor(draft: draft) { dismiss() } } else { Sheet { content } }
        }
        .presentationDetents(mode == .start ? [.height(520), .large] : [.large])
        .onDisappear { job?.cancel() }
    }

    @ViewBuilder private var content: some View {
        switch mode {
        case .start:
            Text("Add a recipe").title(31).padding(.bottom, 14)
            Field(icon: "link", prompt: "Paste a link", text: $link, onPaper: true) { read() }.keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.go)
            Text(problem ?? "From TikTok, Instagram or any website.").font(problem == nil ? .plain(16.5) : .bold(16.5)).foregroundStyle(problem == nil ? Color.softInk : .alarm).padding(.top, 10)
            Button("Get the recipe") { read() }.buttonStyle(MainButton()).disabled(link.trimmingCharacters(in: .whitespaces).isEmpty).padding(.vertical, 16)
            Button { problem = nil; mode = .scan } label: { OptionRow(icon: "text.viewfinder", title: "Scan a cookbook", detail: "Or a handwritten card") }.buttonStyle(.press)
            Button { problem = nil; mode = .write } label: { OptionRow(icon: "mic", title: "Say it or paste it", detail: "A caption, a message, or out loud") }.buttonStyle(.press)
            Button { draft = DraftRecipe(); mode = .check } label: { OptionRow(icon: "pencil", title: "Type it in", detail: "One line at a time") }.buttonStyle(.press)
        case .scan:
            Text("Scan a page").title(31)
            Text(problem ?? "Lay it flat with good light. One page at a time works best.").say(17).padding(.top, 6).padding(.bottom, 20)
            PictureButtons { scan($0) }
            back
        case .write:
            Text("Say it or paste it").title(31)
            Text(problem ?? "Tap the microphone on your keyboard to talk.").say(17).padding(.top, 6).padding(.bottom, 14)
            TextField("Recipe", text: $words, prompt: Text("Fry an onion, add 400 g tomatoes…").foregroundStyle(Color.softInk), axis: .vertical).font(.plain(18)).lineLimit(6...12).padding(15).background(Color.black.opacity(0.07), in: .rect(cornerRadius: 17))
            Button("Make it a recipe") { understand(words, source: "Your own") }.buttonStyle(MainButton()).disabled(words.trimmingCharacters(in: .whitespacesAndNewlines).count < 8).padding(.top, 16)
            back
        case .reading, .check:
            Text("Reading the recipe…").title(31)
            Text("Pulling out the ingredients and steps.").say(17).padding(.top, 6)
            ProgressView().frame(maxWidth: .infinity, minHeight: 140)
            back
        }
    }
    private var back: some View { Button("Back") { job?.cancel(); problem = nil; mode = .start }.font(.bold(17)).frame(maxWidth: .infinity, minHeight: 50).buttonStyle(.press) }

    private func read() {
        guard let url = Importer.url(from: link) else { problem = Importer.Problem.badLink.errorDescription; return }
        run(back: .start) { try await Importer.recipe(at: url) }
    }
    private func scan(_ data: Data) {
        guard let image = Pictures.open(data, largest: 2600) else { problem = "That photo didn't open. Try another."; return }
        mode = .reading
        job = Task {
            do { let text = try await Intelligence.text(in: image); if !Task.isCancelled { understand(text, source: "Scanned") } }
            catch { problem = say(error); mode = .scan }
        }
    }
    private func understand(_ text: String, source: String) {
        words = text
        run(back: .write) { var d = try await Intelligence.recipe(from: text); d.source = source; return d }
    }
    private func run(back: Mode, _ work: @escaping () async throws -> DraftRecipe) {
        mode = .reading; problem = nil
        job = Task {
            do { let d = try await work(); if !Task.isCancelled { draft = d; mode = .check } }
            catch { if !Task.isCancelled { problem = say(error); mode = back } }
        }
    }
    private func say(_ e: Error) -> String {
        if case Intelligence.Problem.unavailable = e { return "Reading loose text needs Apple Intelligence, which is off or not on this iPhone. You can still type it in." }
        return (e as? LocalizedError)?.errorDescription ?? "That didn't work. Try again."
    }
}

/// Check a new recipe, or change one you have.
struct RecipeEditor: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    struct Line: Identifiable { let id = UUID(); var text: String; var old: Ingredient?; var original = "" }
    struct StepLine: Identifiable { let id = UUID(); var text: String; var minutes: Int; var old: CookStep?; var original = "" }

    private let recipe: Recipe?
    private let draft: DraftRecipe
    private let finished: () -> Void
    @State private var name: String
    @State private var minutes: Int
    @State private var servings: Int
    @State private var lines: [Line]
    @State private var steps: [StepLine]
    @State private var allergens: Set<Allergen>
    @State private var gear: Set<Gear>
    @State private var checked: Bool
    @State private var photo: Data?
    @State private var newLine = ""
    @State private var newStep = ""

    init(recipe: Recipe) {
        self.recipe = recipe; draft = DraftRecipe(); finished = {}
        _name = State(initialValue: recipe.name); _minutes = State(initialValue: recipe.minutes); _servings = State(initialValue: recipe.servings)
        _lines = State(initialValue: recipe.ingredients.map { let t = Self.write($0); return Line(text: t, old: $0, original: t) })
        let ing = recipe.ingredients
        _steps = State(initialValue: recipe.steps.map { let t = Engine.text($0, ing, scale: 1, metric: true); return StepLine(text: t, minutes: $0.minutes ?? 0, old: $0, original: t) })
        _allergens = State(initialValue: recipe.allergens); _gear = State(initialValue: Set(recipe.gear.compactMap(\.first))); _photo = State(initialValue: recipe.photo); _checked = State(initialValue: recipe.allergensChecked)
    }
    init(draft: DraftRecipe, finished: @escaping () -> Void) {
        recipe = nil; self.draft = draft; self.finished = finished
        _name = State(initialValue: draft.name); _minutes = State(initialValue: draft.minutes); _servings = State(initialValue: draft.servings)
        _lines = State(initialValue: draft.ingredients.map { let t = Self.write($0); return Line(text: t, old: $0, original: t) })
        _steps = State(initialValue: draft.steps.map { StepLine(text: $0.text, minutes: $0.minutes ?? 0, old: $0, original: $0.text) })
        _allergens = State(initialValue: draft.allergens); _gear = State(initialValue: [.stove]); _photo = State(initialValue: draft.photo); _checked = State(initialValue: false)
    }
    private static func write(_ i: Ingredient) -> String {
        guard let q = i.amount else { return i.name }
        return [q.formatted(.number.precision(.fractionLength(0...2)).grouping(.never).locale(Locale(identifier: "en_US_POSIX"))), i.unit, i.name].filter { !$0.isEmpty }.joined(separator: " ")
    }
    private var fresh: Bool { recipe == nil }
    private var problemPeople: String? {
        let hit = store.eating.filter { !$0.allergies.isDisjoint(with: allergens) }.map(\.name)
        return hit.isEmpty ? nil : Engine.list(hit) + " can't have this"
    }

    var body: some View {
        NavigationStack {
            Form {
                if let p = problemPeople { AllergyAlert(title: p, detail: "You can still save it. Tonight won't suggest it when they're eating.").listRowInsets(EdgeInsets()).listRowBackground(Color.clear) }
                Section {
                    TextField("Name", text: $name).font(.bold(22))
                    Stepper("\(Engine.time(minutes))", value: $minutes, in: 5...720, step: 5)
                    Stepper("For \(servings)", value: $servings, in: 1...24)
                }
                Section {
                    ForEach($lines) { $l in TextField("400 g salmon", text: $l.text) .foregroundStyle(l.old?.guessed == true && l.text == l.original ? Color.alarm : .ink) }.onDelete { lines.remove(atOffsets: $0) }.onMove { lines.move(fromOffsets: $0, toOffset: $1) }
                    TextField("Add an ingredient", text: $newLine).onSubmit { addLine() }
                } header: { Text("Ingredients") } footer: { if lines.contains(where: { $0.old?.guessed == true && $0.text == $0.original }) { Text("Red ones had no amount. Add one, such as 3 tbsp.") } }
                Section("Steps") {
                    ForEach($steps) { $s in
                        VStack(alignment: .leading) {
                            TextField("Step", text: $s.text, axis: .vertical)
                            Stepper(s.minutes == 0 ? "No timer" : Engine.time(s.minutes) + " timer", value: $s.minutes, in: 0...600).font(.plain(15)).foregroundStyle(Color.softInk)
                        }
                    }
                    .onDelete { steps.remove(atOffsets: $0) }.onMove { steps.move(fromOffsets: $0, toOffset: $1) }
                    TextField("Add a step", text: $newStep, axis: .vertical).onSubmit { addStep() }
                    if !newStep.isEmpty { Button("Add this step") { addStep() } }
                }
                Section {
                    Flow { ForEach(Allergen.allCases, id: \.self) { a in Chip(text: a.rawValue, on: allergens.contains(a), onPaper: true) { allergens.formSymmetricDifference([a]) } } }.padding(.vertical, 6)
                    Toggle("I've checked this", isOn: $checked)
                } header: { Text("What's in it") } footer: { Text("Filled in from the ingredients, and it can miss things. Until you've checked it, Tonight won't suggest this to anyone with an allergy.") }
                Section("Cooks on") { Flow { ForEach(Gear.allCases, id: \.self) { g in Chip(text: g.rawValue, on: gear.contains(g), onPaper: true) { gear.formSymmetricDifference([g]) } } }.padding(.vertical, 6) }
                Section("Photo") {
                    if let photo { Plate(recipe: nil, photo: photo, photoID: "editor", size: 130).frame(maxWidth: .infinity).padding(8); Button("Remove photo", role: .destructive) { self.photo = nil } }
                    PictureButtons { photo = Pictures.shrink($0) }.listRowSeparator(.hidden)
                }
            }
            .font(.plain(18)).foregroundStyle(Color.ink).scrollContentBackground(.hidden).background(Color.paper)
            .navigationTitle(fresh ? "Check it over" : "Edit").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss(); finished() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save") { save() }.disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || (lines.isEmpty && newLine.isEmpty)) }
            }
        }
        .preferredColorScheme(.light).interactiveDismissDisabled()
    }

    private func addLine() {
        guard let i = Engine.ingredient(from: newLine) else { return }
        lines.append(Line(text: newLine, old: i, original: newLine)); allergens.formUnion(Engine.allergens(in: [newLine])); newLine = ""
    }
    private func addStep() {
        let t = newStep.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        steps.append(StepLine(text: t, minutes: Engine.minutes(in: t) ?? 0)); newStep = ""
    }

    private func save() {
        addLine(); addStep()
        let ingredients = lines.compactMap { l -> Ingredient? in
            if let old = l.old, l.text == l.original { return old }
            var new = Engine.ingredient(from: l.text)
            if let old = l.old, new?.name == old.name { new?.id = old.id; new?.staple = old.staple; new?.aisle = old.aisle }
            return new
        }
        // Amounts written inside a step follow the scaler only while the ingredients keep their order.
        let sameOrder = recipe.map { $0.ingredients.map(\.id) == ingredients.map(\.id) } ?? false
        let made = steps.compactMap { s -> CookStep? in
            let t = s.text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !t.isEmpty else { return nil }
            let keep = s.old != nil && t == s.original && sameOrder
            return CookStep(id: s.old?.id ?? UUID(), text: keep ? s.old!.text : t, minutes: s.minutes == 0 ? nil : s.minutes, meanwhile: s.old?.meanwhile)
        }
        let names = ingredients.map(\.name)
        let extra = Engine.allergens(in: names).subtracting(allergens)
        let choices: [[Gear]] = gear.isEmpty ? [[.stove]] : Gear.allCases.filter(gear.contains).map { [$0] }
        if let r = recipe {
            r.name = name.trimmingCharacters(in: .whitespaces); r.minutes = minutes; r.servings = servings; r.ingredients = ingredients; r.steps = made
            r.allergens = allergens; r.photo = photo; r.allergensChecked = checked
            if Set(r.gear.compactMap(\.first)) != gear { r.gear = choices }
            // An undo would throw these edits away.
            r.notes = r.notes.map { var n = $0; n.before = nil; return n }
            store.commit(); store.rebuildDeck()
        } else {
            let r = Recipe(name: name.trimmingCharacters(in: .whitespaces), minutes: minutes, servings: servings, source: draft.source, ingredients: ingredients, steps: made, allergens: allergens, gear: choices)
            r.link = draft.link; r.photo = photo; r.allergensChecked = checked
            store.add(r)
        }
        withAnimation { store.message = extra.isEmpty ? "Saved \(name)." : "Saved. It may also contain \(Engine.list(extra.map { $0.rawValue.lowercased() }.sorted()))." }
        dismiss(); finished()
    }
}
