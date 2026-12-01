import Capacitor

/// The app's bridge view controller (referenced by Main.storyboard).
/// Its only job beyond the stock CAPBridgeViewController is registering
/// the project-owned LLT timer Live Activity plugin with the bridge.
class BridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(LLTTimerLiveActivityPlugin())
    }
}
