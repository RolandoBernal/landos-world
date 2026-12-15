import Capacitor

/// The app's bridge view controller (referenced by Main.storyboard).
/// Its only job beyond the stock CAPBridgeViewController is registering
/// the project-owned plugins with the bridge: the LLT timer Live
/// Activity plugin, the LLT timer AlarmKit plugin, and the
/// file-export share-sheet plugin.
class BridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(LLTTimerLiveActivityPlugin())
        bridge?.registerPluginInstance(LLTTimerAlarmPlugin())
        bridge?.registerPluginInstance(LandosWorldExportPlugin())
    }
}
