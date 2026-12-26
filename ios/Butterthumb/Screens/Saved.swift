import SwiftUI

struct SavedScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    let zoom: Namespace.ID
    enum Sort: String, CaseIterable { case made = "Most made", quick = "Quickest", rated = "Top rated" }
    @State private var find = ""
    @State private var sort: Sort = .made
    @State private var naming = false
    @State private var name = ""

    private var found: [Recipe] {
        let f = find.trimmingCharacters(in: .whitespaces)
        let l = f.isEmpty ? store.saved : store.saved.filter { r in r.name.localizedStandardContains(f) || r.ingredients.contains { $0.name.localizedStandardContains(f) } }
        return switch sort {
        case .made: l.sorted { (store.timesMade($0), $0.created) > (store.timesMade($1), $1.created) }
        case .quick: l.sorted { $0.minutes < $1.minutes }
        case .rated: l.sorted { (store.rating($0) ?? 0) > (store.rating($1) ?? 0) }
        }
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                Field(icon: "magnifyingglass", prompt: "Search dishes or ingredients", text: $find).autocorrectionDisabled()
                if find.isEmpty {
                    Text("Dishlists").heading().padding(.top, 24).padding(.bottom, 12)
                    LazyVGrid(columns: [GridItem(.flexible(), alignment: .topLeading), GridItem(.flexible(), alignment: .topLeading)], alignment: .leading, spacing: 22) {
                        ForEach(store.lists) { l in Button { guide.path.append(.list(l.id)) } label: { pile(l) }.buttonStyle(.plain) }
                    }
                    Button { name = ""; naming = true } label: { OptionRow(icon: "plus", title: "New Dishlist", detail: store.lists.isEmpty ? "Group dinners, like date night or under 30 minutes." : nil) }
                        .buttonStyle(.plain).padding(.top, 8)
                }
                Text(find.isEmpty ? (store.saved.count == 1 ? "1 recipe" : "\(store.saved.count) recipes") : (found.isEmpty ? "Nothing with that in it" : "\(found.count) found"))
                    .heading().padding(.top, 22)
                if store.saved.isEmpty {
                    Text("Save dinners from Discover, or add your own.").say().padding(.top, 8)
                    Button("Add a recipe") { guide.adding = true }.buttonStyle(MainButton()).padding(.top, 16)
                } else if find.isEmpty {
                    HStack(spacing: 17) {
                        ForEach(Sort.allCases, id: \.self) { s in
                            Button { withAnimation { sort = s } } label: { Text(s.rawValue).font(.bold(16)).opacity(sort == s ? 1 : 0.55).frame(minHeight: 44) }
                                .buttonStyle(.plain).accessibilityAddTraits(sort == s ? .isSelected : [])
                        }
                    }
                }
                ForEach(found) { r in
                    Button { guide.path.append(.recipe(r.id)) } label: { RecipeRow(recipe: r).matchedTransitionSource(id: r.id, in: zoom) }.buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 60)
        }
        .scrollIndicators(.hidden).scrollDismissesKeyboard(.immediately).fadeTop()
        .alert("New Dishlist", isPresented: $naming) {
            TextField("Summer dinners", text: $name)
            Button("Create") { store.newList(name) }
            Button("Cancel", role: .cancel) {}
        }
    }

    private func pile(_ l: Dishlist) -> some View {
        let r = l.recipeIDs.prefix(3).map { store.recipe($0) }
        return VStack(alignment: .leading, spacing: 2) {
            ZStack(alignment: .topLeading) {
                if r.count > 2 { Plate(recipe: r[2], size: 54).offset(x: 88, y: 56) }
                if r.count > 1 { Plate(recipe: r[1], size: 68).offset(x: 78) }
                Plate(recipe: r.first ?? nil, size: 102).offset(y: 5)
            }
            .frame(width: 148, height: 114, alignment: .topLeading).padding(.bottom, 6)
            Text(l.name).font(.bold(18)).tracking(-0.5)
            Text(l.recipeIDs.count == 1 ? "1 dish" : "\(l.recipeIDs.count) dishes").font(.plain(15.5)).foregroundStyle(Color.softInk)
        }
        .contentShape(.rect).accessibilityElement(children: .combine)
    }
}

struct DishlistScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    @Environment(\.dismiss) private var dismiss
    let list: Dishlist
    let zoom: Namespace.ID
    @State private var naming = false
    @State private var name = ""
    @State private var deleting = false
    private var dinners: [Recipe] { list.recipeIDs.compactMap(store.recipe) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text(list.name).title()
                Text(dinners.count == 1 ? "1 dish." : "\(dinners.count) dishes.").say().padding(.top, 8).padding(.bottom, 12)
                if dinners.isEmpty { Text("Nothing here yet. Open a recipe and tap Saved to put it in this Dishlist.").say() }
                ForEach(dinners) { r in
                    Button { guide.path.append(.recipe(r.id)) } label: { RecipeRow(recipe: r).matchedTransitionSource(id: r.id, in: zoom) }
                        .buttonStyle(.plain).contextMenu { Button("Remove from this Dishlist", role: .destructive) { withAnimation { store.toggle(r, in: list) } } }
                }
                if !dinners.isEmpty {
                    Button {
                        let n = dinners.reduce(0) { $0 + store.shopFor($1, servings: max(1, store.eating.count)) }
                        guide.openShopping()
                        withAnimation { store.message = n == 0 ? "You've got it all, or it's on your list." : "\(n) added for \(list.name)." }
                    } label: { OptionRow(icon: "bag", title: "Shop for all of these") }.buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 24).padding(.bottom, 30)
        }
        .scrollIndicators(.hidden).fadeBottom().background { Table() }.foregroundStyle(Color.ink)
        .safeAreaInset(edge: .bottom) {
            if !dinners.isEmpty {
                Button("Pick one for tonight") {
                    guard let r = dinners.filter({ store.fits($0) }).randomElement() else { withAnimation { store.message = "None of these work for tonight." }; return }
                    store.tonight = r.id; guide.path = []; guide.place = .tonight
                }
                .buttonStyle(MainButton()).padding(.horizontal, 20).padding(.bottom, 10)
            }
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { ShareLink(item: shareText) }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("More", systemImage: "ellipsis") {
                    Button("Rename", systemImage: "pencil") { name = list.name; naming = true }
                    Button("Delete Dishlist", systemImage: "trash", role: .destructive) { deleting = true }
                }
            }
        }
        .alert("Rename Dishlist", isPresented: $naming) {
            TextField("Name", text: $name)
            Button("Save") { let n = name.trimmingCharacters(in: .whitespaces); if !n.isEmpty { list.name = n; store.commit() } }
            Button("Cancel", role: .cancel) {}
        }
        .confirmationDialog("Delete \(list.name)? The recipes stay saved.", isPresented: $deleting, titleVisibility: .visible) {
            Button("Delete Dishlist", role: .destructive) { dismiss(); store.delete(list) }
        }
    }
    private var shareText: String { list.name + "\n\n" + dinners.map { $0.name + ", " + Engine.time($0.minutes) + ($0.link.map { "\n\($0.absoluteString)" } ?? "") }.joined(separator: "\n") }
}

struct DiscoverScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    let zoom: Namespace.ID
    @State private var saving: Recipe?
    private var ideas: [Recipe] {
        store.recipes.filter { $0.starter }.sorted { (store.isSafe($0) ? 1 : 0, store.score($0)) > (store.isSafe($1) ? 1 : 0, store.score($1)) }
    }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Dinners to try. The ones you're closest to making come first.").say()
                if let first = ideas.first { hero(first) }
                HStack(alignment: .top, spacing: 14) { column(0); column(1) }
                Text("Good to know").heading().padding(.top, 22)
                ForEach(Basics.all) { idea in
                    VStack(alignment: .leading, spacing: 4) { Text(idea.title).font(.bold(19)).tracking(-0.5); Text(idea.why).say(17) }.padding(.vertical, 6).accessibilityElement(children: .combine)
                }
            }
            .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 60)
        }
        .scrollIndicators(.hidden).fadeTop()
        .sheet(item: $saving) { SaveSheet(recipe: $0) }
    }
    private func column(_ n: Int) -> some View {
        LazyVStack(alignment: .leading, spacing: 22) {
            if n == 1 { Spacer().frame(height: 26) }
            ForEach(Array(ideas.dropFirst().enumerated()).filter { $0.offset % 2 == n }.map(\.element)) { r in card(r) }
        }
    }
    private func hero(_ r: Recipe) -> some View {
        Button { guide.path.append(.recipe(r.id)) } label: {
            VStack(alignment: .leading, spacing: 4) {
                Plate(recipe: r, size: 300, lifted: true)
                    .background { Glow(recipe: r) }
                    .scrollTransition { content, phase in content.rotationEffect(.degrees(phase.value * 40)).scaleEffect(1 - abs(phase.value) * 0.12) }
                    .frame(maxWidth: .infinity).padding(.vertical, 10)
                Text(r.name).title(38)
                Text(Engine.time(r.minutes)).say()
                if let c = store.clashText(r) { Text(c).font(.bold(15)).foregroundStyle(Color.alarm) }
            }
            .multilineTextAlignment(.leading).contentShape(.rect).accessibilityElement(children: .combine)
        }
        .buttonStyle(.plain)
    }

    private func card(_ r: Recipe) -> some View {
        let size = CGFloat(150)
        return ZStack(alignment: .topTrailing) {
            Button { guide.path.append(.recipe(r.id)) } label: {
                VStack(alignment: .leading, spacing: 3) {
                    Plate(recipe: r, size: size).matchedTransitionSource(id: r.id, in: zoom) { $0.clipShape(RoundedRectangle(cornerRadius: size / 2)) }.padding(.bottom, 8)
                    Text(r.name).font(.bold(17)).tracking(-0.5)
                    Text(store.missing(r).isEmpty ? "You've got everything" : "You've got \(r.ingredients.count - store.missing(r).count) of \(r.ingredients.count)").font(.plain(15)).foregroundStyle(Color.softInk)
                    if let c = store.clashText(r) { Text(c).font(.bold(15)).foregroundStyle(Color.alarm) }
                }
                .multilineTextAlignment(.leading).contentShape(.rect).accessibilityElement(children: .combine)
            }
            .buttonStyle(.plain)
            Button { saving = r } label: {
                Image(systemName: r.saved ? "bookmark.fill" : "bookmark").font(.system(size: 17, weight: .semibold)).frame(width: 44, height: 44).background(Color.paper, in: .circle)
            }
            .buttonStyle(.plain).accessibilityLabel(r.saved ? "\(r.name) is saved" : "Save \(r.name)")
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct SaveSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let recipe: Recipe
    @State private var name = ""
    var body: some View {
        Sheet {
            Text("Save \(recipe.name)").title(31).padding(.bottom, 8)
            if let c = store.clashText(recipe) { Text(c + ".").font(.bold(17)).foregroundStyle(Color.alarm).padding(.bottom, 6) }
            ForEach(store.lists) { l in
                Button { store.toggle(recipe, in: l) } label: { OptionRow(title: l.name, detail: l.recipeIDs.count == 1 ? "1 dish" : "\(l.recipeIDs.count) dishes", on: l.recipeIDs.contains(recipe.id)) }.buttonStyle(.plain)
            }
            Field(icon: "plus", prompt: "New Dishlist", text: $name, onPaper: true) { store.newList(name, with: recipe); name = "" }.submitLabel(.done).padding(.top, 8)
            Button(recipe.saved ? "Done" : "Save") {
                if !name.trimmingCharacters(in: .whitespaces).isEmpty { store.newList(name, with: recipe) }
                if !recipe.saved { store.setSaved(recipe, true) }
                dismiss()
            }
            .buttonStyle(MainButton()).padding(.top, 18)
            if recipe.saved {
                Button("Remove from Saved") { store.setSaved(recipe, false); dismiss() }.font(.bold(17)).frame(maxWidth: .infinity, minHeight: 48).buttonStyle(.plain)
            }
        }
        .presentationDetents([.medium, .large]).sensoryFeedback(.selection, trigger: recipe.saved)
    }
}
