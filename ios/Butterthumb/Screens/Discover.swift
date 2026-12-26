import SwiftUI

/// Dishcovery: the dinners you're closest to making, then the whole shelf.
struct DiscoverScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    let zoom: Namespace.ID
    @State private var search = ""
    @State private var kind = "All"
    @State private var chef: String?
    @State private var shown = 30
    private static let kinds: [(String, [String])] = [("All", []), ("Pasta", ["pasta", "spaghetti", "linguine", "tagliatelle", "lasagne", "risotto", "noodle"]), ("Soup", ["soup", "broth", "chowder"]),
        ("Chicken", ["chicken"]), ("Fish", ["fish", "salmon", "cod", "prawn", "tuna", "seabass", "sea bass", "crab", "mussel"]), ("Curry", ["curry", "dal", "masala", "korma"]),
        ("Salad", ["salad", "slaw"]), ("Bread", ["bread", "loaf", "focaccia", "bun", "roll", "scone"]), ("Sweet", ["cake", "tart", "pie", "pudding", "biscuit", "cookie", "brownie", "mousse", "ice cream", "crumble", "meringue"])]

    private var ready: [Recipe] {
        store.recipes.filter { $0.starter }.sorted { (store.isSafe($0) ? 1 : 0, store.score($0)) > (store.isSafe($1) ? 1 : 0, store.score($1)) }
    }
    private var pool: [LibraryDish] {
        let words = search.lowercased()
        let wanted = Self.kinds.first { $0.0 == kind }?.1 ?? []
        let shelf = chef.map(DishLibrary.dishes(by:)) ?? DishLibrary.all
        return shelf.filter { d in
            (wanted.isEmpty || wanted.contains { d.name.lowercased().contains($0) }) &&
            (words.isEmpty || d.name.lowercased().contains(words) || d.chef.lowercased().contains(words) || d.lines.contains { $0.lowercased().contains(words) })
        }
    }
    /// A different dinner leads every day, from the ones readers liked best.
    private var today: LibraryDish? {
        let loved = DishLibrary.all.filter { $0.score >= 4.5 && $0.votes >= 10 }
        guard !loved.isEmpty else { return DishLibrary.all.first }
        return loved[(Calendar.current.ordinality(of: .day, in: .era, for: .now) ?? 0) * 37 % loved.count]
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                Field(icon: "magnifyingglass", prompt: "Search \(DishLibrary.all.count) chefs' recipes", text: $search).padding(.horizontal, 24)
                kindRow
                if search.isEmpty && kind == "All" && chef == nil {
                    if let today { lead(today) }
                    chefRow
                    rail("Ready with what you have") { ForEach(ready.prefix(8)) { r in starterCard(r) } }
                    rail("Half an hour, no more") { ForEach(DishLibrary.all.filter { $0.minutes > 0 && $0.minutes <= 30 }.prefix(24)) { card($0) } }
                    ForEach(DishLibrary.chefs.prefix(8), id: \.self) { name in
                        rail(name) { ForEach(DishLibrary.dishes(by: name).prefix(16)) { card($0) } }
                    }
                    Text("Good to know").heading().padding(.top, 30).padding(.horizontal, 24)
                    ForEach(Basics.all) { idea in
                        VStack(alignment: .leading, spacing: 4) { Text(idea.title).font(.bold(19)).tracking(-0.5); Text(idea.why).say(17) }.padding(.vertical, 6).padding(.horizontal, 24).accessibilityElement(children: .combine)
                    }
                } else { grid }
            }
            .padding(.top, 8).padding(.bottom, 60)
        }
        .scrollIndicators(.hidden).scrollDismissesKeyboard(.immediately).fadeTop()
        .onChange(of: search) { shown = 30 }
        .onChange(of: kind) { shown = 30 }
        .onChange(of: chef) { shown = 30 }
    }

    private var kindRow: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) { ForEach(Self.kinds, id: \.0) { k in Chip(text: k.0, on: kind == k.0) { withAnimation(.spring(duration: 0.4)) { kind = k.0 } } } }
                .padding(.horizontal, 24)
        }
        .scrollIndicators(.hidden).padding(.top, 12)
        .sensoryFeedback(.selection, trigger: kind)
    }

    private func open(_ d: LibraryDish) { guide.path.append(.recipe(store.open(d))) }

    private func painted(_ d: LibraryDish, _ size: CGFloat) -> some View {
        PaintedPlate(name: d.name, ingredients: d.lines, size: size)
    }

    private func lead(_ d: LibraryDish) -> some View {
        Button { open(d) } label: {
            VStack(alignment: .leading, spacing: 0) {
                painted(d, 360)
                    .visualEffect { content, proxy in
                        let y = proxy.frame(in: .scrollView).minY
                        return content.rotationEffect(.degrees(y / 5)).scaleEffect(1 + max(-60, min(0, y - 130)) / 900)
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 14)
                Text(d.name).title(40)
                Text("Today's find, from \(d.chef).").say().padding(.top, 6)
            }
            .multilineTextAlignment(.leading).padding(.horizontal, 24).contentShape(.rect).accessibilityElement(children: .combine)
        }
        .buttonStyle(.press)
    }

    private func detail(_ d: LibraryDish) -> String { d.minutes > 0 ? "\(d.chef), \(Engine.time(d.minutes))" : d.chef }

    /// The way in: each chef, shown by their best-loved plate.
    private var chefRow: some View {
        rail("The chefs") {
            ForEach(DishLibrary.chefs, id: \.self) { name in
                Button { withAnimation(.spring(duration: 0.5, bounce: 0.2)) { chef = name } } label: {
                    VStack(spacing: 10) {
                        if let best = DishLibrary.dishes(by: name).first { painted(best, 112) }
                        Text(name).font(.bold(15)).tracking(-0.4).multilineTextAlignment(.center).lineLimit(2, reservesSpace: true)
                    }
                    .frame(width: 116).contentShape(.rect)
                    .scrollTransition(.interactive, axis: .horizontal) { content, phase in content.scaleEffect(1 - abs(phase.value) * 0.2).offset(y: abs(phase.value) * 14) }
                    .accessibilityElement(children: .combine)
                }
                .buttonStyle(.press)
            }
        }
    }

    private func rail(_ title: String, @ViewBuilder cards: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(title).heading().padding(.horizontal, 24)
            ScrollView(.horizontal) {
                LazyHStack(alignment: .top, spacing: 18) { cards() }.scrollTargetLayout().padding(.horizontal, 24).padding(.vertical, 8)
            }
            .scrollTargetBehavior(.viewAligned).scrollIndicators(.hidden).scrollClipDisabled()
        }
        .padding(.top, 30)
    }

    private func card(_ d: LibraryDish) -> some View {
        Button { open(d) } label: {
            tile(d.name, detail: detail(d)) { painted(d, 172) }
        }
        .buttonStyle(.press)
    }
    private func starterCard(_ r: Recipe) -> some View {
        Button { guide.path.append(.recipe(r.id)) } label: {
            tile(r.name, detail: store.missing(r).isEmpty ? "You've got everything" : "You've got \(r.ingredients.count - store.missing(r).count) of \(r.ingredients.count)") {
                Plate(recipe: r, size: 172).matchedTransitionSource(id: r.id, in: zoom) { $0.clipShape(RoundedRectangle(cornerRadius: 86)) }
            }
        }
        .buttonStyle(.press)
    }
    /// Plates roll in from the side as the row moves.
    private func tile(_ name: String, detail: String, @ViewBuilder plate: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            plate()
                .scrollTransition(.interactive, axis: .horizontal) { content, phase in
                    content.rotationEffect(.degrees(phase.value * 55)).scaleEffect(1 - abs(phase.value) * 0.18).offset(y: abs(phase.value) * 18)
                }
                .padding(.bottom, 10)
            Text(name).font(.bold(17)).tracking(-0.5).lineLimit(2, reservesSpace: true)
            Text(detail).font(.plain(15)).foregroundStyle(Color.softInk)
        }
        .frame(width: 172, alignment: .leading).multilineTextAlignment(.leading).contentShape(.rect).accessibilityElement(children: .combine)
    }

    @ViewBuilder private var grid: some View {
        let found = pool
        if let chef {
            HStack(alignment: .firstTextBaseline) {
                Text(chef).title(34)
                Spacer()
                Button("All chefs") { withAnimation { self.chef = nil } }.font(.bold(17)).frame(minHeight: 44).buttonStyle(.press)
            }
            .padding(.horizontal, 24).padding(.top, 18)
        }
        Text(found.isEmpty ? "Nothing by that name. Try one ingredient." : "\(found.count) dinners").say().padding(.horizontal, 24).padding(.top, 16)
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 16), GridItem(.flexible())], spacing: 26) {
            ForEach(found.prefix(shown)) { d in
                Button { open(d) } label: {
                    VStack(alignment: .leading, spacing: 3) {
                        painted(d, 160)
                            .scrollTransition { content, phase in content.rotationEffect(.degrees(phase.value * 30)).scaleEffect(1 - abs(phase.value) * 0.14) }
                            .padding(.bottom, 10)
                        Text(d.name).font(.bold(17)).tracking(-0.5).lineLimit(2, reservesSpace: true)
                        Text(detail(d)).font(.plain(15)).foregroundStyle(Color.softInk)
                    }
                    .multilineTextAlignment(.leading).contentShape(.rect).accessibilityElement(children: .combine)
                }
                .buttonStyle(.press)
                .onAppear { if d.id == found.prefix(shown).last?.id { shown += 30 } }
            }
        }
        .padding(.horizontal, 24).padding(.top, 16)
    }
}

/// A painted dinner, sitting on the table like the photographed ones.
struct PaintedPlate: View {
    let name: String
    let ingredients: [String]
    var size: CGFloat
    @Environment(\.displayScale) private var scale
    var body: some View {
        Image(uiImage: Painter.image(name: name, ingredients: ingredients, size: Int(size * scale)))
            .resizable().frame(width: size, height: size).clipShape(.circle)
            .background {
                Circle().fill(.black.opacity(0.5)).padding(2)
                    .shadow(color: Color(red: 0.08, green: 0.09, blue: 0.14).opacity(0.34), radius: size * 0.07, x: size * 0.05, y: size * 0.09)
            }
            .accessibilityHidden(true)
    }
}
