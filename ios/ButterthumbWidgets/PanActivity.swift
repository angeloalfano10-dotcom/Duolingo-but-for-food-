import ActivityKit
import SwiftUI
import WidgetKit

@main struct ButterthumbWidgets: WidgetBundle {
    var body: some Widget { PanActivity() }
}

/// A small frying pan whose rim empties as the time runs down.
struct LittlePan: View {
    let state: PanTimerAttributes.ContentState
    var size: CGFloat
    private let glow = Color(red: 1, green: 0.773, blue: 0.627)

    var body: some View {
        HStack(spacing: -size * 0.06) {
            ZStack {
                Circle().fill(Color(white: 0.16))
                ProgressView(timerInterval: state.started...max(state.ends, state.started), countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                    .progressViewStyle(.circular).tint(glow)
                Circle().fill(glow.opacity(0.9)).frame(width: size * 0.22, height: size * 0.22).offset(x: -size * 0.08, y: size * 0.05)
            }
            .frame(width: size, height: size)
            Capsule().fill(Color(white: 0.45)).frame(width: size * 0.42, height: size * 0.13)
        }
        .accessibilityHidden(true)
    }
}

private struct TimeLeft: View {
    let state: PanTimerAttributes.ContentState
    var body: some View {
        Text(timerInterval: state.started...max(state.ends, state.started), countsDown: true).monospacedDigit().multilineTextAlignment(.trailing)
    }
}

struct PanActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: PanTimerAttributes.self) { context in
            HStack(spacing: 16) {
                LittlePan(state: context.state, size: 46)
                VStack(alignment: .leading, spacing: 2) {
                    Text(context.attributes.dish).font(.headline).lineLimit(1)
                    Text(context.attributes.name).font(.subheadline).opacity(0.75)
                }
                Spacer(minLength: 8)
                TimeLeft(state: context.state).font(.system(size: 34, weight: .semibold)).frame(maxWidth: 110, alignment: .trailing)
            }
            .foregroundStyle(.white).padding(18)
            .activityBackgroundTint(Color(red: 0.133, green: 0.145, blue: 0.176))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { LittlePan(state: context.state, size: 40).padding(.leading, 6) }
                DynamicIslandExpandedRegion(.trailing) { TimeLeft(state: context.state).font(.title.weight(.semibold)).frame(maxWidth: 100, alignment: .trailing) }
                DynamicIslandExpandedRegion(.bottom) { Text("\(context.attributes.dish), \(context.attributes.name.lowercased())").font(.subheadline).lineLimit(1) }
            } compactLeading: {
                LittlePan(state: context.state, size: 20)
            } compactTrailing: {
                TimeLeft(state: context.state).frame(maxWidth: 52)
            } minimal: {
                LittlePan(state: context.state, size: 18)
            }
        }
    }
}
