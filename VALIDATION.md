# Validation record

## v5.43.0 Vietnamese baseline

- Automated regression suite: 63 passed, 0 failed, 0 skipped.
- Actual ONNX/WASM synthesis and exact cache replay passed for all five trained speakers.
- The bundled decoder emits 512 samples per latent frame; duration and optional ending-release calculations now use that measured value.
- Tests cover all cadence rows and five pitch settings, phone/tone preservation, articulation floors, pause timing, final-word preservation, duration-limit reporting, mastering, export, caching and cancellation.
- All 45 section numbers and index targets remain valid: Voice, Timing, Script, Generate/Export, Setup.
- Shared-policy build consistency and JavaScript syntax checks are included.

## Actual model timing

Phrase: “Chúng ta cùng bảo vệ sự thật và phẩm giá của mọi người” (13 spoken tokens, manual focus on “sự thật”).

| Speaker ID | Target WPM | Estimated speech WPM | Total seconds with pauses |
|---|---:|---:|---:|
| 0 | 122.5 | 122.38 | 7.399 |
| 1 | 120 | 119.88 | 7.532 |
| 2 | 125 | 124.96 | 7.267 |
| 3 | 130 | 130.12 | 7.020 |
| 4 | 127.5 | 127.74 | 7.131 |

All five test phrases reached their targets within 0.25 WPM, with no duration-limit warning. Actual waveform durations matched governed speech plus pauses within 2 ms. Samples were finite and nonzero. See tests/live-model-results.json.

These timing and signal checks are not listening scores. Human listening quality, formal British pronunciation and perfect foreign-word articulation were not established. Browser rendering and target-phone performance were not tested; navigation tests use a simulated DOM and real synthesis uses the bundled browser WASM runtime inside Node.

## v5.46.0 English voice addition

This release adds the Kokoro English synthesis path. The legacy regression results above cover the earlier Vietnamese baseline and do not validate the new English worker, Cloudflare asset proxy, or browser audio output. No automated tests or listening checks were run for the v5.46.0 changes in this update.
