# Performance Findings and Next Candidates

## v5.43.0 refinement

Deliberate 260–270 estimated WPM speech uses fewer decoder frames than the former 200–210 WPM grid. Pauses are inserted after synthesis and do not consume equivalent inference time. No playback waits were added. The measured decoder hop is 512 samples per frame.

## Implemented in v5.37.0

1. Removed the Web Audio quick-playback scheduler and four-chunk credit gate.
2. Removed live PCM16 conversion and the live mastering pass from neural generation.
3. Removed deliberate inter-chunk rest intervals; a zero-delay event-loop turn remains for cancellation.
4. Started recording storage while text planning runs, then allowed storage writes to overlap inference.
5. Used one larger chunk limit from the first chunk onward: 128, 224 or 320 characters by device mode.
6. Increased the transfer-safe phrase cache from 8 MiB to 24 MiB.
7. Added per-stage timing for G2P, encoder, duration, latent preparation, flow and decoder, plus storage finalization and cache reuse.

Configured punctuation pauses are inserted after neural inference. Their audible duration does not consume equivalent AI processing time.

## Best next experiments

1. **Threaded WebAssembly build.** The current model bundle contains the single-thread WASM runtime. A hosted build could add the threaded runtime and COOP/COEP headers, then benchmark two and four inference threads. This may accelerate flow and decoder work, but it increases memory pressure and cannot be assumed to help every phone.
2. **WebGPU backend.** Add a compatible ONNX Runtime WebGPU bundle and benchmark each of the four models separately. Keep WASM fallback. Model/operator compatibility and device-specific startup cost must be verified before making it a default.
3. **Quantized model variants.** INT8 or mixed-precision flow/decoder models could reduce compute and memory. Vietnamese tone accuracy, sibilants and speaker identity need listening regression tests before release.
4. **Persistent content-addressed cache.** Store generated chunks across sessions in IndexedDB using model, text and acoustic settings as the key. Add a storage ceiling and eviction policy. This is most useful when editors revise only a few lines of the same news script.
5. **Post-generation master prebuild.** After neural inference finishes, build the 16-bit listening master automatically while the UI shows finalizing. This makes the first Listen action immediate but does not shorten neural generation and competes for CPU if started too early.

Use the new stage readout to choose the next experiment. If `flow` and `decoder` dominate, runtime/backend changes have the highest potential. If storage finalization is material, batch IndexedDB writes. If cache hits are high, persistent caching offers the best practical improvement.
