# Lua Script Testing v. 0.0.1

[Open Lua Script Testing](https://rcfamily772-commits.github.io/squadding-quads-overlays/lua-script-testing/) · [All Squadding Quads tools](https://rcfamily772-commits.github.io/squadding-quads-overlays/tools/) · [Download the ELRS demo](SQ-ELRS-Preview.zip)

Try an EdgeTX Lua tool or a full-screen widget in your browser. Open or drop a UTF-8 Lua file or ZIP, review the source and press **Run**. Edits stay in the current tab. Use **Save Lua** before leaving to keep the source for the selected script. Save the original ZIP separately for its images.

## Try the examples

- **SQ ELRS** opens on a neutral 480 × 320 colour display. Tap the dial to select the next sample packet rate. Switch between Black Label, Angry Karen and Full on Wild. The values follow you across all three designs. The three sample power levels (25, 50 and 100 mW) are for layout testing. This demo cannot bind receivers, read the RF module or set its power. Use the [official ExpressLRS tool](https://www.expresslrs.org/quick-start/transmitters/lua-howto/) to configure hardware.
- **Link monitor** reads RSSI and link quality. Open Inputs and lower RQly to see the gauge respond.
- **Button check** reports keys and tap coordinates. Try the wheel, PAGE or the arrow keys.
- **Battery** is a full-screen widget. Change tx-voltage to test it.
- **New script** gives you a small editable tool to build on.

### Handset identification

The browser and unknown targets display EdgeTX. On supported 480 × 320 radios the preview reads the firmware target from the second result of [getVersion()](https://luadoc.edgetx.org/latest/api-reference/system/get-version/). The label is a short firmware ID. It makes no assumptions about the module, radio edition or transmitter power.

## Controls

| Action | Desktop or radio control |
| --- | --- |
| Start or restart from the editor | Run or Ctrl / Cmd + Enter |
| Scroll the wheel | Hover over the LCD and scroll, use arrow keys or press the left and right buttons |
| Select | ENT or Enter |
| Next or previous page | PAGE or Page Down, Page Up for previous |
| Return | RTN or Escape |
| Send touch input | Tap, click or drag on the display |
| Freeze or advance | Pause, then Step to process one frame |
| Save the display | Camera icon, at the selected native pixel dimensions |
| Find a script error | Select the line number in the console when available |

## Compatibility

The 0.0.1 simulator uses [Fengari](https://fengari.io/) through the [existing browser bundle](../pack-lottery/test-bench/vendor/fengari.js) in a dedicated worker. It runs Lua 5.3 source with a limited EdgeTX interface. Uploaded files are parsed in memory and stay in your browser.

- Lua chunks can print or return a value. One-time tools can return a table with an optional `init` and a `run(event, touch)` function. Widgets use `create(zone, options)` and `refresh(widget, event, touch)` with a full-screen zone and default options.
- [The adapter](adapter.lua) defines the simulated events, constants and functions. It includes text, bitmap, line, rectangle, circle, triangle, gauge, number and timer drawing. Fonts, timing, colours, themes and monochrome rendering are approximations.
- Seven displays are available. Colour sizes are 480 × 320, 480 × 272, 320 × 240, 320 × 480 and 800 × 480. Monochrome sizes are 128 × 64 and 212 × 64.
- Inputs supply RSSI, RQly, 1RSS, tx-voltage, RxBt, thr, ail, ele and rud. Unknown sources return zero. Audio and haptic requests appear in the console.
- Real RF, ELRS module settings, CRSF serial communication, external modules, file I/O, SD writes, native graphical controls and firmware-specific menus are outside this version. Test on your actual radio before relying on a script in flight.

## Files and limits

Use a modern browser with Web Workers, createImageBitmap and DecompressionStream with raw deflate support. ZIP packages may contain several scripts. Choose one entry in the editor and keep the original radio folder structure for images. The tester resolves a bitmap by path, then by unique filename. Loading another Lua module from the entry script is unsupported.

- Up to 512 KiB per Lua source and 32 scripts in a ZIP.
- Up to 16 MiB compressed, 32 MiB expanded and 512 entries. Standard stored or deflated ZIPs only.
- Up to 128 PNG or BMP images, 4 MiB each, 2048 pixels per side and 8 megapixels combined.
- Each frame has an instruction budget and a maximum of 2048 drawing commands. A watchdog stops unresponsive workers. Complex scripts can exceed these limits. Review scripts before running them.

## Local development

Serve the repository root with `python3 -m http.server 8000` and open [the local tester](http://localhost:8000/lua-script-testing/). Keep the sibling pack-lottery directory available for the Lua engine. No build or account is needed.
