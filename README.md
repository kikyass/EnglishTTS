# Global TV Voice Studio v5.46.0 — English + Vietnamese Voice-Over

## English Kokoro voice

English now uses Kokoro-82M through the browser-first `kokoro-js` runtime. The q8 ONNX weights and the selected voice pack are downloaded on first use, then synthesis runs in a dedicated browser worker on the user's device. The default speaker is `af_heart`; American and British English speakers and a 0.80×–1.20× speed control are available.

The model files are fetched through the same-origin Cloudflare route `/api/kokoro/<allowlisted-path>`. That route pins the upstream model snapshot and allowlists the tokenizer, q8 ONNX file and seven English voice packs, so the browser does not request Hugging Face model files directly. English text is processed locally and is not sent to an inference API. The browser downloads the Kokoro JavaScript runtime from the version-pinned jsDelivr package on demand.

Kokoro-82M model weights and the Kokoro JavaScript package are Apache-2.0. See [the official model card](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) and [Kokoro.js](https://github.com/hexgrad/kokoro/tree/main/kokoro.js) for their licenses and voice details. First use downloads about 92 MB of q8 model weights plus one small voice pack; the English model is loaded only when the user generates or previews an English recording.

The existing Vietnamese engine and controls remain available by selecting Vietnamese in the Voice language control. Its trained speakers, settings, save/export workflow and `/api/model/<filename>` proxy are retained.

## Global vocal refinement

The shared engine applies these rules to every voice, dialect and reading style, including expression Off:

- Five cadence rows target 260, 262.5, 265, 267.5 and 270 estimated WPM. Neural durations are adjusted before decoding, with compensation for selected pitch. Old grid IDs and saved voice selections remain compatible.
- Active phonemes have minimum durations; stop consonants such as T, D, K and P receive extra protection. Phoneme sequences and Vietnamese lexical tones remain unchanged. Forced syllable joining and silence compression are disabled even in imported settings.
- Mark critical words with `[[double brackets]]` for 0.2–0.4 second anticipation pauses. A small Vietnamese/English keyword vocabulary supplies automatic focus when manual focus is absent; this is a heuristic, not semantic understanding of every philosophical point.
- Focused sentence endings receive 0.6–1.0 second reflection pauses. Breathing minimums include 240 ms commas, 380 ms semicolons, 340 ms colons, 600 ms periods and 700 ms questions. Longer custom and paragraph pauses remain available. Progressive stretching remains optional; focused endings stay capped at one second before paragraph spacing.
- Small phrase-level pitch variation, restrained emphasis, warm body and clearer upper frequencies support grounded delivery. Terminal audio remains intact; filler tapering preserves at least 94% of the voiced tail.

Vietnamese WPM is estimated from normalized spoken tokens. Vietnamese spaces often divide syllables within words, and the Vietnamese pronunciation system adapts English words. English Kokoro uses its own speaker and speed controls. Pauses lower whole-recording WPM, shown separately. Finite model-frame duration and bounded stretching can prevent some Vietnamese phrases from reaching their target; generation reports this constraint.

The Vietnamese model does not guarantee formal British Received Pronunciation or perfect foreign-word articulation. Use the English Kokoro path for native English voice options. Naturalness, accent and eloquence still require listening review.

Edit `globaltv-refinement.js` and run `node sync-refinement.cjs` to synchronize the embedded policy. The build refuses mismatched app/worker copies. The bundled decoder emits 512 samples per latent frame, verified using actual model output.

Optional integration check:

```bash
GLOBALTV_MODEL_DIR=/path/to/extracted/model-assets node tests/live-model-check.cjs
```

The application is grouped into five numbered categories:

1. **1.0 Voice & Reading Style:** dialect, six derived voice types, pitch/tempo/gain grid, voice character, expression and natural speech. ON AIR follows Reading Style.
2. **2.0 Speech Timing & Pauses:** segment release, comma/period endings, pause presets, word boundaries, punctuation and paragraphs.
3. **3.0 Script & Pronunciation:** script editor, samples, language and custom pronunciations.
4. **4.0 Generate, Listen & Export:** complete recording generation, audio processing, final playback and WAV export.
5. **5.0 Setup & App Settings:** model status, device performance, chunk/cache and settings import/export/defaults.

See CONTROL_PANEL.md for the complete 45-section hierarchy. Examples of nested sections are 1.3.0.1 Pitch & Voice Character and 1.4.2.1 Filler Speech.

## Interface

The desktop layout has a persistent numbered index alongside the workspace. On narrower screens the index collapses above the content. Each numbered topic has a stable anchor; index navigation reveals closed parent groups, respects reduced-motion settings and sets keyboard focus. Open/closed advanced sections are saved separately from speech settings.

The controls are authored in their final location in index.html. The layout-only storage key saves disclosure state.

## Voice-over generation

- There is no live or quick playback path. Playback unlocks after every chunk is generated and archived.
- Neural inference runs continuously without playback credits, buffer waits or inter-chunk rest delays.
- The worker transfers original Float32 source only. Mastering and PCM conversion run when the completed recording is played or exported.
- Storage initialization overlaps text planning, and chunk writes continue asynchronously during inference.
- Low Power, Balanced and Faster use 128, 224 and 320-character contexts from the first chunk onward in the Vietnamese engine; English uses the selected limit to split long passages before Kokoro synthesis.
- The session cache holds up to 24 MiB of unchanged generated phrases.
- Generation metrics separate total generation, neural/voice processing, storage finalization, real-time factor, cache reuse and the largest neural stages.

## Preserved voice behavior

- Five trained neural speakers, grouped into Northern and Southern dialects.
- Six derived voice types in each dialect: Bass, Baritone, Tenor, Alto, Mezzo and Soprano. These are acoustic variants, not twelve trained people.
- A 5 × 5 pitch/tempo grid, with 260–270 estimated WPM targets and default gain levels of 72%, 79%, 86%, 93% and 100%.
- The default Other foreign word pause is 0 ms before and 0 ms after; pronunciation-duration treatment remains active.
- Segment chunks divide only after recognized punctuation; unpunctuated phrases are not split by character, word, quote, newline, or memory-cap boundaries.
- Foreign, English-looking and custom-English words no longer receive a pause before speech. Their enunciation and pronunciation-duration treatment remain active, and punctuation pauses remain independent.
- Ten independent reading styles; existing comma/filler behavior and pronunciation rules.
- 5 ms speech-end release allowance and 0 final-word extension by default.
- 23 tuning controls and 30 pause fields (breathing locked on; compression and forced joining locked off); saved settings and settings JSON import/export.

The original model assets remain unchanged. See PERFORMANCE_NOTES.md for the next optimization candidates and their tradeoffs.

## Files and build

The standalone HTML builder still targets the original embedded Vietnamese model. The English Kokoro path in this release is for the modular HTTPS/Cloudflare deployment because it uses the same-origin Cloudflare model route.

The modular source ZIP contains the editable HTML, application JavaScript, Vietnamese and English workers, build scripts, service worker, regression tests, documentation and `assets/vietnamese_g2p.js`. The Vietnamese model uses `/api/model/<filename>`; Kokoro assets use `/api/kokoro/<allowlisted-path>`. Both are same-origin Worker routes, avoiding direct browser model requests to Hugging Face. Model weights are not duplicated in the source ZIP. To rebuild the legacy standalone Vietnamese HTML using an existing standalone model bundle:

The v5.46.0 archive also includes the freshly generated `dist/` directory. From its root, install dependencies and run `npx wrangler deploy` for a terminal deployment; run `npm run build` first after changing source files. Cloudflare Workers Builds can use `npm run build` as the build command and `npx wrangler deploy` as the deploy command.

```bash
python build.py --embedded-html /path/to/existing-standalone.html --output /path/to/GlobalTV_Voice_Studio_V5_38_0_Offline_Voice_Over.html
```

For modular use, serve the directory over HTTPS or localhost according to the app's model-loading requirements; an uncached build does not include the model weights. The first English use needs an internet connection to load the pinned Kokoro runtime and model assets.

## Cloudflare Workers deployment

The source package includes `cloudflare-worker.js`, `wrangler.toml`, and Node and Python build scripts. The Cloudflare ZIP uploader does not support this Wrangler project. For browser-only deployment, put the source tree in a GitHub or GitLab repository, then connect the existing Worker under **Settings → Builds**. Set the root directory to the repository root, the build command to `npm run build`, and the deploy command to `npx wrangler deploy`. Cloudflare Workers Builds then builds `dist/` and deploys the Worker without a Windows machine. This is Cloudflare's supported Git-connected build flow. `wrangler.toml` routes both `/api/model/*` and `/api/kokoro/*` through the Worker before static assets.

For a terminal-based deployment, run `npm run build` and then `npx wrangler deploy` from this directory. Static files are built into `dist/`; the two model endpoints proxy only their fixed allowlists from Hugging Face. Neither endpoint accepts arbitrary upstream URLs. The Wrangler project targets the existing `englishhtts` Worker shown in the Cloudflare dashboard; change `name` in `wrangler.toml` only if deploying under a different Worker name.

## Existing regression checks

```bash
node --test tests/*.test.cjs
```

The repository's existing test suite covers the Vietnamese engine, caching, voice selection, timing and WAV export. The new English Kokoro path is not covered by those legacy tests.

All five original speakers passed the bundled-model integration check. Perceived pronunciation and naturalness still require listening review on the target device.
