import ActivityKit
import Foundation

/// Shared Live Activity model for the LLT timers (Phase 3, Step 2).
///
/// Compiled into BOTH the app target (where LLTTimerLiveActivityPlugin
/// starts, updates, and ends activities) and the LLTTimerWidget extension
/// target (where the lock-screen / Dynamic Island UI renders them), so
/// this file's target membership must cover both.
///
/// Privacy: the activity carries only the timer's purpose, its approved
/// display title, and timestamps — no record or health data of any kind.
@available(iOS 16.2, *)
struct LLTTimerActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// Epoch milliseconds when the timer ends. The only dynamic
        /// value: adjusting the timer updates it.
        var endsAt: Double
    }

    /// "pre-meal" or "low-glucose-recheck".
    var purpose: String
    /// Approved display title ("Pre-Meal Timer" / "Recheck Glucose").
    var title: String
    /// Epoch milliseconds when the timer started. Static per activity;
    /// also the identity the plugin uses to keep start idempotent.
    var startedAt: Double
}
