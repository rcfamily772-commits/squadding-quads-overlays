# SQ Quad Finder · v0.1.0 beta

**A free, read-only search tool for colour EdgeTX radios with ExpressLRS telemetry.** Disarm before opening it. Use it on foot to compare signal strength while searching for a downed model.

[Try the actual Lua script with simulated readings](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/) · [Download the radio ZIP](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/SQ-Quad-Finder-v0.1.0.zip) · [Single Lua file](SCRIPTS/TOOLS/SQFind.lua)

## Quick start

1. Unzip the download. Copy only `SCRIPTS/TOOLS/SQFind.lua` to the same path on the SD card. Leave your other files in place. No extra images or sounds are needed.
2. Remove the props for a bench test. Use the correct model, powered receiver and telemetry. Under **Model → Telemetry**, discover sensors and look for **TRSS**, **1RSS** or **2RSS**. Keep the standard names. Stop discovery before opening the tool.
3. On a colour radio running EdgeTX with Lua (target 2.11+), choose **SYS → Tools → SQ Quad Finder**. The tool starts sampling immediately. Use touch or turn the wheel / use + and − to highlight a button, then press Enter. Exit goes back or closes the tool. One-time tools may suspend other Lua scripts.
4. Test beside a visible, stationary quad before relying on it outside. Confirm that the source and dBm change when you move. Keep the model disarmed and monitor the battery and VTX temperature. The tool sends no flight controller, VTX or transmitter power commands.
5. With the props still removed, disconnect receiver power during the test. The finder should stop beeping and blank the current reading after the radio detects the loss. Confirm a new trend builds when power and telemetry return.

## Walking a search

Choose a landmark and press **Mark**. Walk a few paces with your radio held consistently. Compare two short walks from that spot. A reading of −70 dBm is stronger than −90 dBm. The change by the cue covers about three seconds. The change next to Mark compares against the stored spot. Press Mark again to replace it. The graph shows the latest readings on the right. Faster, higher beeps indicate stronger readings. **Mute** only silences this tool.

| Status | What to do |
| --- | --- |
| Sampling | Hold the radio steady while the filter fills. |
| Weak or Steady | Try a different line from your mark. |
| Warmer | Keep walking that line if the gain holds up. |
| Colder | Retrace your steps to the last better spot. |
| Strong | Slow down and look around. Check grass and branches. |
| Link lost | Return to the last usable spot. Current guidance and tones stop. |
| No sensor / No data | Check discovery, names, telemetry and receiver power. Reopen after discovery. |
| New base | The sensor or reported uplink power has changed. Make a new mark. |

**Found** asks you to confirm by sight and stops the timer. **New search** resets the readings and GPS memory. Nothing is saved to the SD card.

**Info** shows the source and most recent eligible GPS reading seen while the tool was open. It needs fresh `GPS` and `Sats` data with at least six satellites. The age is time since observation. Satellite count cannot guarantee a good position. Check the coordinates before exiting. If power was lost before opening the tool, use DVR footage, previously saved telemetry or a separate buzzer.

Signal strength cannot provide a compass bearing, exact distance or guaranteed location. A thrown battery or dead receiver stops live tracking. Terrain, antenna orientation, reflections and changing output power can mislead the search.

## What changed and why

The concept comes from **Kraken Finder by KrakenFPVRC**. This is an independent implementation. The previous script, artwork and MSP code are not bundled.

| Behaviour examined in Kraken Finder | SQ Quad Finder |
| --- | --- |
| Prefers TRSS, otherwise uses the larger uplink reading each frame | Favours fresh TRSS. On fallback it sticks to one working antenna. A change of source or observed uplink TPWR clears the peak, trend and mark. |
| Applies smoothing per display refresh and compares against one older sample | Samples at a target of 5 Hz, takes a rolling median of three and filters it with 40% weight on the new median. Compares two three-sample averages 15 sample intervals apart. |
| Uses the raw reading for heat and tones | Uses filtered readings for the graph, peak, comparison, beeps and cues. A 4 dB move starts a trend. It releases inside 2 dB. Weak at or below −92 dBm and Strong at or above −55 dBm are heuristics. A falling trend takes priority over Strong. |
| Prompts for recovery after sustained high signal, with taps outside the button also accepted | Allows manual confirmation at any strength, including after a dropout. Only an explicit second action ends the search. |
| Can request VTX pit or low power over MSP and attempts to restore on exit | Keeps the tool read-only. An interrupted connection can prevent confirmation of a restore. Use your normal video heat management. |

TRSS measures the telemetry downlink at the transmitter. The 1RSS and 2RSS fallbacks measure the uplink at the receiver and can shift with dynamic transmitter power. Without TPWR, a power change cannot be detected. A short outage clears the trend but keeps an existing mark and peak for the same source and observed power. The time shown during loss is since the last accepted reading. Sensor freshness is limited to what EdgeTX reports.

## Verification and limits

Run `lua tests/replay.lua` from this directory using Lua 5.3 or 5.4. The test mocks the EdgeTX APIs and checks the screen text, bounds, loss and reacquisition, isolated spikes, positive and negative RSSI, power and antenna changes, GPS, keys, touch and mute. Display presets are 320×240, 480×272, 480×320, 320×480 and 800×480. Software replay and browser tests passed. Physical radio, thermal and outdoor range tests are pending.

The web page runs the same download with the existing [Fengari runtime](../pack-lottery/test-bench/vendor/LICENSE.txt) and a local [adapter](demo.lua). It simulates telemetry and approximates radio fonts. Presets are snapshots. **Play walk** advances time. The browser starts muted. The radio starts with tones enabled. The site uses a Latin subset of Barlow Condensed ExtraBold Italic under the [SIL Open Font License](OFL.txt).

[ExpressLRS sensor reference](https://www.expresslrs.org/faq/) · [EdgeTX telemetry](https://manual.edgetx.org/v2.11/color-radios/model-settings/telemetry) · [EdgeTX source freshness](https://luadoc.edgetx.org/latest/api-reference/sources/get-source-value/) · [EdgeTX one-time scripts](https://luadoc.edgetx.org/latest/api-overview/script-types/one-time-scripts/)
