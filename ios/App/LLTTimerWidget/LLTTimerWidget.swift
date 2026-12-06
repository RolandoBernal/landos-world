import ActivityKit
import SwiftUI
import WidgetKit

/// Live Activity UI for the LLT timers (Phase 3, Step 2): the timer's
/// title and a live countdown — nothing else. The countdown is rendered
/// by the system from a closed date interval, so it stays correct while
/// the app is suspended and stops at zero instead of counting past it.
@main
struct LLTTimerWidgetBundle: WidgetBundle {
    var body: some Widget {
        LLTTimerLiveActivityWidget()
    }
}

struct LLTTimerLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LLTTimerActivityAttributes.self) { context in
            // Lock screen / banner presentation.
            HStack(spacing: 8) {
                Text(context.attributes.title)
                    .font(.headline)
                Spacer()
                Text(timerInterval: Self.range(for: context), countsDown: true)
                    .font(.title3.monospacedDigit())
                    .multilineTextAlignment(.trailing)
            }
            .padding()
            .activityBackgroundTint(Color.black.opacity(0.35))
            .activitySystemActionForegroundColor(Color.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(context.attributes.title)
                        .font(.headline)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(timerInterval: Self.range(for: context), countsDown: true)
                        .font(.title3.monospacedDigit())
                }
            } compactLeading: {
                Image(systemName: "timer")
            } compactTrailing: {
                Text(timerInterval: Self.range(for: context), countsDown: true)
                    .font(.caption.monospacedDigit())
                    .frame(width: 48)
            } minimal: {
                Image(systemName: "timer")
            }
        }
    }

    /// Closed interval for the system-rendered countdown: from the
    /// timer's start to its current end. A closed interval is what makes
    /// the rendered countdown clamp at zero at expiry.
    private static func range(
        for context: ActivityViewContext<LLTTimerActivityAttributes>
    ) -> ClosedRange<Date> {
        let start = Date(timeIntervalSince1970: context.attributes.startedAt / 1000)
        let end = Date(timeIntervalSince1970: max(context.state.endsAt, context.attributes.startedAt + 1000) / 1000)
        return start...end
    }
}
