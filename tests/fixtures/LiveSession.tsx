import { mount, signal, Text, View } from "nsh";
import { createLiveSession } from "../../cfd";

// Exercise the public client with the native runtime's fetch, crypto and persistent Storage.
function Probe() {
  const session = createLiveSession({ apiKey: "fixture-key", secret: "fixture-secret", passphrase: "fixture-pass" });
  const message = signal("Ready");
  async function submit() {
    try {
      const result = await session.place({ symbol: "XAUUSD.s", orderType: "market", side: "buy", qty: "0.30" });
      message.set(result.status);
    } catch (e) { message.set(String(e)); }
  }
  return <View><View role="button" onPress={submit}><Text>Submit fixture</Text></View><Text>{message()}</Text></View>;
}
mount(Probe);
