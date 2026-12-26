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
                        ForEach(store.lists) { l in Button { guide.path.append(.list(l.id)) } label: { pile(l) }.buttonStyle(.press) }
                    }
                    Button { name = ""; naming = true } label: { OptionRow(icon: "plus", title: "New Dishlist", detail: store.lists.isEmpty ? "Group dinners, like date night or under 30 minutes." : nil) }
                        .buttonStyle(.press).padding(.top, 8)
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
                                .buttonStyle(.press).accessibilityAddTraits(sort == s ? .isSelected : [])
                        }
                    }
                }
                ForEach(found) { r in
                    Button { guide.path.append(.recipe(r.id)) } label: { RecipeRow(recipe: r).matchedTransitionSource(id: r.id, in: zoom) }.buttonStyle(.press)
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
                        .buttonStyle(.press).contextMenu { Button("Remove from this Dishlist", role: .destructive) { withAnimation { store.toggle(r, in: list) } } }
                }
                if !dinners.isEmpty {
                    Button {
                        let n = dinners.reduce(0) { $0 + store.shopFor($1, servings: max(1, store.eating.count)) }
                        guide.openShopping()
                        withAnimation { store.message = n == 0 ? "You've got it all, or it's on your list." : "\(n) added for \(list.name)." }
                    } label: { OptionRow(icon: "bag", title: "Shop for all of these") }.buttonStyle(.press)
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
                Button { store.toggle(recipe, in: l) } label: { OptionRow(title: l.name, detail: l.recipeIDs.count == 1 ? "1 dish" : "\(l.recipeIDs.count) dishes", on: l.recipeIDs.contains(recipe.id)) }.buttonStyle(.press)
            }
            Field(icon: "plus", prompt: "New Dishlist", text: $name, onPaper: true) { store.newList(name, with: recipe); name = "" }.submitLabel(.done).padding(.top, 8)
            Button(recipe.saved ? "Done" : "Save") {
                if !name.trimmingCharacters(in: .whitespaces).isEmpty { store.newList(name, with: recipe) }
                if !recipe.saved { store.setSaved(recipe, true) }
                dismiss()
            }
            .buttonStyle(MainButton()).padding(.top, 18)
            if recipe.saved {
                Button("Remove from Saved") { store.setSaved(recipe, false); dismiss() }.font(.bold(17)).frame(maxWidth: .infinity, minHeight: 48).buttonStyle(.press)
            }
        }
        .presentationDetents([.medium, .large]).sensoryFeedback(.selection, trigger: recipe.saved)
    }
}
