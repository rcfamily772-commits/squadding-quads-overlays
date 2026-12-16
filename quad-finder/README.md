# SQ Quad Finder v1.5 · Standard and Angry Karen

**A free, read-only search tool for colour and monochrome EdgeTX radios with ExpressLRS telemetry.** Disarm before opening it. Walk with your radio to see whether to continue or retrace your steps. With GPS on both the radio and quad you can also see which way to turn.

[Select your radio and try the Lua tool](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/) · [Boxer demo](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/?radio=boxer) · [Pocket demo](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/?radio=pocket)

## Choose an edition

[Try Angry Karen on a T22 DUO](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/?edition=karen&radio=t22duo) · [Try Angry Karen on a Pocket](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/?edition=karen&radio=pocket)

[Try the dual GPS walk](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/?gps=1#demo) · [Try it with Angry Karen](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/?edition=karen&gps=1#demo)

Pick **Standard** for the original prompts or **Angry Karen** to race her to the quad. Your radio detects its own screen size. Each edition runs from one Lua file. Keep the original filenames and you can install both side by side. No extra images or sound packs are needed.

| Edition | ZIP with guide | Lua only | Tool name |
| --- | --- | --- | --- |
| Standard colour | [Colour ZIP](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/SQ-Quad-Finder-Colour-v1.5.zip) | [SQFind.lua](SCRIPTS/TOOLS/SQFind.lua) | SQ Quad Finder |
| Standard mono | [Mono ZIP](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/SQ-Quad-Finder-Mono-v1.5.zip) | [SQMono.lua](SCRIPTS/TOOLS/SQMono.lua) | SQ Finder Mono |
| Angry Karen colour | [Karen colour ZIP](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/SQ-Quad-Finder-Angry-Karen-Colour-v1.5.zip) | [SQKaren.lua](SCRIPTS/TOOLS/SQKaren.lua) | SQ Angry Karen |
| Angry Karen mono | [Karen mono ZIP](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/SQ-Quad-Finder-Angry-Karen-Mono-v1.5.zip) | [SQKMono.lua](SCRIPTS/TOOLS/SQKMono.lua) | SQ Karen Mono |

| Screen | Radio examples |
| --- | --- |
| 320×240 | HelloRadio V12 / V12 Max*, RadioMaster GX10, Flysky PA01 |
| 480×272 | TX16S / MKII, HelloRadio V15 / V15 Ultra*, V16, Jumper T16 |
| 480×320 | Jumper T15 / Pro, T22 / DUO*, RadioMaster TX15 |
| 320×480 portrait | Flysky NV14, EL18 |
| 800×480 | RadioMaster TX16S MK3 |
| 128×64 mono | RadioMaster Boxer, Pocket, GX12, TX12 MKII, Zorro |
| 212×64 mono | FrSky X9D Plus 2019, X9E |

The presets follow the [EdgeTX display target list](https://github.com/EdgeTX/edgetx-sdcard/blob/master/sdcard.json). Starred variants use the family layout for preview. The simulator approximates the fonts. The list describes screen layouts, with hardware testing still pending. Your radio needs a Lua-enabled build and working ExpressLRS telemetry.

## Quick start

1. Unzip the edition matching your radio. Copy the Lua file into `/SCRIPTS/TOOLS/` on the radio SD card. If updating, replace the matching file and reopen the tool. Check **Info** for v1.5. If you have a GPS-equipped quad, look for GPS and Sats during sensor discovery too.
2. Remove the props for a bench test. Use the correct model, powered receiver and telemetry. Under **Model → Telemetry**, discover sensors and look for **TRSS**, **1RSS** or **2RSS**. Keep the standard names. Stop discovery before opening the tool.
3. On EdgeTX with Lua (target 2.11+), open **SYS → Tools** and choose the tool name in the table above. Sampling starts immediately. Turn the wheel or use + and − to highlight a command. Press Enter to select it. Touch works on compatible colour screens. Exit goes back or closes the tool. One-time tools may suspend other Lua scripts.
4. Test beside a visible, stationary quad before relying on it outside. Confirm that the source and dBm change when you move. Keep the model disarmed and monitor the battery and VTX temperature. The tool sends no flight controller, VTX or transmitter power commands.
5. With the props still removed, disconnect receiver power during the test. The finder should stop beeping and blank the current reading after the radio detects the loss. Confirm a new trend builds when power and telemetry return.

## Walking a search

### Live arrow

First disarm the quad. Find a clear route on foot and keep looking where you are going. The arrow describes your recent walk, so turning the radio on the spot cannot tell you where the quad is.

- **RF AHEAD** (up) means the signal has been getting stronger. Continue a few paces to check. **RF BACK** (down) means it has weakened. Retrace your last steps to a better spot. **RF SCAN** means there is no confirmed direction. Try a different line from your mark.
- **GPS** and a number in metres means two independent positions are available. This is an approximate straight-line horizontal distance. **WALK** asks you to walk steadily in a straight line for at least six metres to establish your direction. Up is the way you are walking. **FWD R** means ahead on your right and **BACK L** means behind on your left. On supported colour radios the pointer rotates to the calculated angle. Mono and other displays use eight directions.
- Near the reported position (under about 10 m) **NEAR** hides the turn arrow. Slow down and search by sight and sound. After a stop, sharp turn or poor movement estimate, expect to see WALK until a new heading is established. The display can lag your actual movements.
- To use GPS guidance the radio needs its own GPS hardware and a valid EdgeTX getTxGPS() fix. The quad must also send fresh GPS and Sats. Both need at least six satellites. Without both positions the finder uses signal guidance. With the quad GPS alone, you can still read its last coordinates under Info. No phone, internet or map is needed.
- Never treat a signal arrow as a compass. Trees, reflections, antenna angle, your body and transmit power can change the reading. The arrow clears on a confirmed loss and starts afresh when the link recovers. The beeps and graph always follow signal strength, including in GPS mode.

### Mark and compare

Choose a landmark and press **Mark**. Walk a few paces with your radio held consistently. Compare two short walks from that spot. A reading of −70 dBm is stronger than −90 dBm. The trend covers about three seconds. The change next to Mark compares against the stored spot. The small monochrome layout puts the original marked value under Info. Press Mark again to replace it. The graph shows the latest readings on the right. Faster, higher beeps indicate stronger readings. **Mute** only silences this tool.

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

On the Boxer and Pocket the selected command is highlighted in reverse video. **Found** asks you to confirm by sight and stops the timer. **New search** resets the readings and GPS memory. Nothing is saved to the SD card.

**Info** shows two counters for the current search. **Gaps** counts short interruptions that recovered on retry. **Lost** counts times the finder lost usable signal data after tracking began. These counters describe the finder’s readings and cannot diagnose an RC failsafe. Both reset with **New search**.

While waiting for a fresh report, the display briefly holds its last reading. The finder pauses tones, new graph points and marking. A radio stream loss or a fresh zero TQly stops guidance on the next check. If readings remain unavailable 0.6 seconds after the last good sample, the finder uses a fresh fallback if possible or shows **Link lost**.

**Info** shows the source and most recent eligible GPS reading seen while the tool was open. It needs fresh `GPS` and `Sats` data with at least six satellites. The age is time since observation. Satellite count cannot guarantee a good position. Check the coordinates before exiting. If power was lost before opening the tool, use DVR footage, previously saved telemetry or a separate buzzer.

Signal strength cannot provide a compass bearing, exact distance or guaranteed location. A thrown battery or dead receiver stops live tracking. Terrain, antenna orientation, reflections and changing output power can mislead the search.

## What changed in v1.5

- All four single-file tools now use the same live direction logic, automatic GPS detection and existing signal dropout protection. Open **Info** to verify the version. Karen has separate turn prompts.
- Signal arrows wait for three consecutive qualifying comparisons, reject excessive fluctuation and drop on a recent reversal. The fast comparison uses 18 filtered samples. To pick up slower gains and losses the finder also fits a line across six one-second averages. The number on screen always shows the shorter comparison. Short missed reports add no points. A sensor switch, known uplink power change, confirmed link loss or new search clears the arrow history.
- The GPS arrow fits a course through several recent radio positions and compares it to the line between radio and quad. It checks recent progress against the longer walk, rejects implausible position jumps and uses a small margin at sector boundaries. It discards a stale target and never uses a stored take-off position or the quad's heading as the pilot's current direction. Automatic close-range mode releases at 13 m to limit flicker.
- Try **Play walk** for an RF example or **GPS walk** to see the arrow turn as a simulated pilot passes a stationary quad. These use fictional readings. A GPS preview on a particular screen does not imply that the real radio includes GPS.
- Earlier downloads remain available for [Standard colour](SQ-Quad-Finder-Colour-v0.2.1.zip), [Standard mono](SQ-Quad-Finder-Mono-v0.2.1.zip), [Karen colour](SQ-Quad-Finder-Angry-Karen-Colour-v0.2.2.zip) and [Karen mono](SQ-Quad-Finder-Angry-Karen-Mono-v0.2.2.zip).

## What changed in Angry Karen v0.2.2

- The signal, trend, beeps, GPS, loss detection and controls match Standard v0.2.1. The build checks that the four scripts share the same telemetry code.
- The prompts change with the signal. Stay on a search status for five seconds and Karen gets another line. **Warmer** starts with “You're closer. So is Karen!” on larger displays. Small screens use shorter lines. Signal warnings and setup instructions stay plain.
- Only the pilot can confirm **Found**. Karen’s race is a joke. Keep the quad disarmed, watch your footing and use the readings for guidance.
- Switch editions on the [same download page](https://rcfamily772-commits.github.io/squadding-quads-overlays/quad-finder/?edition=karen). The radio selector controls the preview and ZIP. Copy the URL to share your combination.

## What changed in v0.2.1

- Fixed repeated **Strong → Link lost → Sampling** resets during normal gaps between link reports. Both editions retry on the next available frame after 40 ms. A retry never extends the last good reading’s timestamp.
- A short gap on an active antenna or in TPWR no longer discards a mark. Changing sensor or reported uplink power still starts a new comparison.
- Open **Info** for the version, recovered gaps and losses. No model or ExpressLRS settings need changing for this update.
- Previous downloads remain available for [colour](SQ-Quad-Finder-Colour-v0.2.0.zip) and [mono](SQ-Quad-Finder-Mono-v0.2.0.zip).

### Why the warning could repeat every 1.2 seconds

The finder samples every 200 ms. ExpressLRS defaults to a [240 ms interval](https://github.com/ExpressLRS/ExpressLRS/blob/master/src/lib/OPTIONS/options.cpp#L182) for [link statistics sent to the handset](https://github.com/ExpressLRS/ExpressLRS/blob/master/src/src/tx_main.cpp#L1393-L1416). EdgeTX tracks [current and fresh readings separately](https://luadoc.edgetx.org/latest/api-reference/sources/get-source-value/). Its [timeout counter](https://github.com/EdgeTX/edgetx/blob/main/radio/src/telemetry/telemetry.cpp#L421-L435) can clear [the freshness flag](https://github.com/EdgeTX/edgetx/blob/main/radio/src/telemetry/telemetry_sensors.h#L144-L147) just before the next report. The two intervals line up every 1.2 seconds. The old code cleared the filter on any missed poll, even with a steady receiver. Actual timing depends on firmware and configuration.

## What changed in v0.2.0

- The monochrome edition uses only standard black and white drawing calls and physical key events. Coordinates occupy separate rows. A wide display adds the reference value and a larger reading.
- The colour edition adapts its fonts and shows the three-second change separately on 800×480.
- The browser selector accepts a radio name or any of seven dimensions. It runs the corresponding Lua download, with simulated button controls on the monochrome layouts. You can share the current preview URL.
- The [first colour release](SQ-Quad-Finder-v0.1.0.zip) remains available for existing links.

## Original design review

The concept comes from **Kraken Finder by KrakenFPVRC**. This is an independent implementation. The previous script, artwork and MSP code are not bundled.

| Behaviour examined in Kraken Finder | SQ Quad Finder |
| --- | --- |
| Prefers TRSS, otherwise uses the larger uplink reading each frame | Favours fresh TRSS. On fallback it sticks to one working antenna. A change of source or observed uplink TPWR clears the peak, trend and mark. |
| Applies smoothing per display refresh and compares against one older sample | Samples at a target of 5 Hz, takes a rolling median of three and filters it with 40% weight on the new median. Compares two three-sample averages 15 sample intervals apart. |
| Uses the raw reading for heat and tones | Uses filtered readings for the graph, peak, comparison, beeps and cues. A 4 dB move starts the fast trend, which releases inside 2 dB. The arrow also evaluates a slower six-second trend and checks for reversals before giving a direction. Weak at or below −92 dBm and Strong at or above −55 dBm are heuristics. A falling trend takes priority over Strong. |
| Prompts for recovery after sustained high signal, with taps outside the button also accepted | Allows manual confirmation at any strength, including after a dropout. Only an explicit second action ends the search. |
| Can request VTX pit or low power over MSP and attempts to restore on exit | Keeps the tool read-only. An interrupted connection can prevent confirmation of a restore. Use your normal video heat management. |

TRSS measures the telemetry downlink at the transmitter. The 1RSS and 2RSS fallbacks measure the uplink at the receiver and can shift with dynamic transmitter power. Without TPWR, a power change cannot be detected. A confirmed loss clears the trend but keeps an existing mark and peak for the same source and observed power. The time shown during loss is since the last accepted reading. Sensor freshness is limited to what EdgeTX reports.

## Verification and limits

Run `lua tests/replay.lua`, `lua tests/mono.lua`, `lua tests/karen.lua`, `lua tests/timing.lua` and `lua tests/direction.lua` from this directory using Lua 5.3 or 5.4. Run `python3 build.py` to check the shared signal code and package the four standalone scripts. The test mocks the EdgeTX APIs and checks the screen text, bounds, loss and reacquisition, isolated spikes, positive and negative RSSI, power and antenna changes, GPS, keys, touch and mute. Display presets are 320×240, 480×272, 480×320, 320×480, 800×480, 128×64 and 212×64. The timing test uses 384 twelve-second simulations per edition with 24 phase offsets, four display update patterns and signals of −16 and −98 dBm. It also checks prolonged gaps, immediate loss indications, reacquisition and antenna fallback. The Karen layout test checks text bounds, overlaps, cue changes, buttons, GPS and loss handling. Direction tests replay RF ramps, noise, dropouts, sensor resets, GPS turns, stops, jitter, missing fixes and close approaches. v1.5 has been tested in software only. Fonts, GPS hardware support and outdoor accuracy need confirmation on your radio.

The web page runs the same download with the existing [Fengari runtime](../pack-lottery/test-bench/vendor/LICENSE.txt) and a local [adapter](demo.lua). It simulates telemetry and approximates radio fonts. Presets are snapshots. **Play walk** advances time. The browser starts muted. The radio starts with tones enabled. The site uses a Latin subset of Barlow Condensed ExtraBold Italic under the [SIL Open Font License](OFL.txt).

[EdgeTX radio GPS](https://luadoc.edgetx.org/2.11/api-reference/gps/gettxgps/) · [ExpressLRS sensor reference](https://www.expresslrs.org/faq/) · [EdgeTX telemetry](https://manual.edgetx.org/v2.11/color-radios/model-settings/telemetry) · [EdgeTX source freshness](https://luadoc.edgetx.org/latest/api-reference/sources/get-source-value/) · [EdgeTX one-time scripts](https://luadoc.edgetx.org/latest/api-overview/script-types/one-time-scripts/)
