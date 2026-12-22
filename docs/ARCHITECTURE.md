# Architecture

## Two static entries

The Vite multi-page build serves the poster at / and the studio at /studio.html. A normal navigation keeps Three.js off the landing page and gives the studio a well-defined exit. Both use the same CSS tokens and small pre-paint theme script. Missing storage defaults to light. Only light or dark is persisted.

There is no application server, database, account, saved preset API, sharing API or application telemetry. A backend would add latency, user data obligations and an availability dependency without helping the local performance. Static GETs for HTML and assets suffice for readiness. The GitHub and information links are ordinary navigation. All code, fonts, model bytes and WASM are served by the same host. No service worker caches a stale model.

## Ownership and timing

1. **UI and session** — src/main.js owns the selected performer, two independent state records, mode transitions, drawing requests and the camera session. It checks the current session after awaits and releases late streams. A generation counter prevents a delayed model import overriding a reset or a subsequent choice. The DOM holds simple shared controls. No second store mirrors them.
2. **Capture** — src/camera.js selects and verifies lenses. src/capture.js owns a worker per active camera, a video frame callback with animation-frame fallback, an initialization and inference timeout and one transferable bitmap in flight. Stale result sizes or hand counts are discarded. Termination cancels callbacks and frees the worker. Hidden or departing pages stop the camera and audio. Returning requires explicit restart.
3. **Inference** — src/landmarks.js loads local MediaPipe on demand in the module worker. GPU initialization can retry on CPU. The bitmap is closed after inference. Only the page and worker exchange observations.
4. **Coordinates** — src/tracking.js uses source pixels, a palm basis, normalized tip displacements, a calibrated dead zone and time-dependent smoothing. src/hands.js combines predicted position and handedness before the cover transform and mirror. Ambiguous occlusion can still switch identity.
5. **Performance** — src/performance.js interprets gestures and adds assisted moves. src/physics.js integrates capped 120 Hz steps. src/rig.js solves reach-limited joints. src/puppet.js owns one renderer, camera, shared lighting, per-actor geometry and materials. The guitar targets rotate with the instrument. Projected end positions feed the SVG strings. Rendering can continue between inferences and rests when the preview settles.
6. **Animation** — src/animation.js stores versioned, stage-normalized root transforms, markers, five control vectors, and secondary motion. It samples eased keyframes independently of render timing; src/main.js owns timeline editing, playback, undo/redo, and local JSON import/export. Playback reuses the existing IK renderer. It does not provide ground contact or locomotion.
7. **Recording** — src/recording.js composites only the camera video and WebGL canvas into an offscreen canvas before MediaRecorder encodes it. SVG threads, markers, status, and controls are not recording sources. The optional audio track comes from the existing synthesized output; no microphone is requested. Export is a user-initiated local download.
8. **Imports** — src/import.js and GLTFLoader load on first use. Only the documented rigid subset is accepted. Imported pieces can be reselected until replacement or reset. Retiring an actor disposes GPU geometry, material copies and textures. A page owns its WebGL context for its lifetime.
9. **Audio** — src/music.js maps threshold crossings to damped synthesized strings and a short lookahead accompaniment. The UI enables sound on user actions. Stopping clears timers and buffers and closes the context. No audio input is used.
10. **Delivery** — vite.config.js validates the optional public origin and mirrors production headers on preview. vercel.json owns production delivery policy. A separate configuration service would expose no useful mutable data.

Strict JS checks cover capture, quality and theme boundaries. Remaining ES modules use behavioral tests and lint. A wholesale framework or language migration would add risk to the timing path.
