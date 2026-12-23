# AR Puppet Studio improvement plan

## Purpose

Evolve the existing hand-controlled marionette prototype into a local-first
animation and storytelling studio. Keep hand tracking as an editing input and
preserve the current puppet-theatre experience. Build on the existing Vite,
Three.js, MediaPipe, spring, and IK systems; do not replace the application or
add a backend.

## Audit findings

### Existing architecture

- `studio.html` is the editor surface. `src/main.js` owns the performers,
  selected performer, camera lifecycle, preview/live mode, render scheduling,
  and the DOM overlays.
- `src/capture.js` schedules video frames for the MediaPipe worker. It is not a
  video recorder. The app currently has no `MediaRecorder`, video export,
  saved animation, keyframe, or timeline implementation.
- The stage layers camera video, a transparent Three.js canvas, an SVG thread
  layer, and HTML marker buttons. `src/main.js` draws strings separately from
  the WebGL canvas. A screen capture would therefore include editor overlays;
  there is no existing in-app recording path whose behavior can be fixed.
- `src/tracking.js` converts tracked hand landmarks into a screen-space root
  transform and five control targets. `src/physics.js` advances those targets
  through capped, fixed-step springs. `src/rig.js` solves reach-limited
  two-bone limbs, and `src/puppet.js` builds and renders the actors with an
  orthographic camera.
- Preview dots and camera tracking both ultimately drive the same five puppet
  controls. The current actor pose is therefore capturable as structured
  data: a root transform plus five 2D control vectors. The IK rig can continue
  solving the limbs when those controls are interpolated.
- `src/performance.js` adds gesture cues and periodic Dance/Walk offsets.
  Those offsets are time-based limb movement, not root translation, a world
  gravity simulation, floor collision, gait, or foot locking.
- The stage is a 2D screen-space marionette view, not a grounded 3D world.
  Its miniature boards and shadow are CSS decorations; neither establishes
  collision geometry. The physics `gravity` value biases the spring motion.
- `src/music.js` synthesizes audio locally through Web Audio. Camera access
  explicitly requests no microphone. There is no account, backend, or
  animation persistence; theme preference is the only current persistent app
  state.

### Reported issues and evidenced causes

| Feedback                                    | Current behavior and cause                                                                                                                                                                                                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The product's practical purpose is unclear. | The app demonstrates hand-controlled puppetry, gesture cues, imported rigid characters, and synthesized guitar, but has no sequence creation, video export, or saved work. The studio should make the authoring-to-story flow explicit rather than present tracking as the product.   |
| Threads appear in a recording.              | No app recording feature exists. Threads are SVG and markers are HTML outside the Three.js canvas, so capturing the whole page/stage would capture those editing layers. A clean export must composite only the camera background and rendered puppet, not record the editor surface. |
| Users cannot animate from snapshots.        | No pose/keyframe data model or playback exists. The current performer state already supplies a small structured pose representation suitable for versioned snapshots and deterministic interpolation.                                                                                 |
| Characters float and stay in place.         | The stage is screen-space and has no ground, collision, or root locomotion. Existing Walk only alters limbs periodically. Static CSS boards/shadow and spring gravity do not provide physical contact.                                                                                |

## Architecture decisions

1. **Keep marionette mode intact.** Add animation as a separate, deterministic
   path for the existing performer state. During playback, sampled keyframes
   drive the same `frame` and `motion` inputs used by the current renderer;
   live hand data must not overwrite the sampled pose.
2. **Make recording independent of editor DOM.** Add a compositor canvas that
   draws the camera video (when active) and the WebGL puppet canvas. Do not
   draw SVG strings, marker buttons, status, controls, or diagnostics. Recording
   must not acquire the microphone or stop tracking/simulation. Include the
   app's synthesized output only when an audio context is already active.
3. **Use versioned pose data, not screenshots.** Store actor identity, a
   normalized stage root transform, normalized string markers, and the five
   structured control vectors. Stage normalization permits reopening a
   sequence at another viewport size. Imported model geometry is not embedded
   in an animation file; loading a sequence that names an imported model
   requires that model to be imported again.
4. **Interpolate what the current renderer actually supports.** Use linear
   interpolation with smoothstep easing for root position, scale, marker
   positions, and control vectors. Interpolate the existing Z-only orientation
   along the shortest angular path; quaternion SLERP adds no value until the
   actor has a 3D orientation. Keep limb lengths constrained by the existing
   IK solver. Discrete character identity and mirror side switch at a keyframe
   boundary, not halfway through a segment.
5. **Do not label pose interpolation as walking.** A future grounded mode
   should be a deliberately bounded 2.5D stage, not a pretend physics engine
   bolted onto the camera-driven screen-space rig. First prove root travel,
   standing foot targets, deterministic stepping, and foot contact with the
   existing IK. Add gravity or collision only if that stage model needs them.
6. **Keep storage local and user-controlled.** Save/load animation sequences
   as JSON files in the browser; do not add accounts, cloud storage, paid
   services, or application APIs.

## Implementation priorities

### 1. Clean preview and video export

- Add a clean-preview state that hides editing threads, markers, and diagnostic
  UI without changing tracking or simulation.
- Add a browser-native recording compositor and `MediaRecorder` export with
  explicit unsupported-browser and recording-error states.
- Confirm the encoded output is a real playable video and contains no editor
  overlays. Camera and synthesized music remain local; recording never requests microphone access. Optional on-device voice cues are separate and unavailable during recording.

### 2. Structured pose snapshots

- Capture/restore a selected performer's root transform, marker positions, and
  five control vectors.
- Normalize stage-space values and validate versioned imported JSON.
- Test round-trip restoration, malformed input handling, and resizing.

### 3. Deterministic keyframe playback

- Interpolate the structured snapshots with bounded easing and shortest-path
  root rotation.
- Support play, pause, end behavior, and scrubbing from one time-based sampler;
  playback must be independent of render frame rate.
- Bypass live-pose preparation and spring advancement for the animated
  performer while playback is active. Resume existing live manipulation after
  playback stops.

### 4. Beginner timeline and local sequences

- Provide a compact responsive timeline for adding/deleting poses, adjusting
  transition duration, scrubbing, and undo/redo.
- Save and load versioned sequence JSON locally with clear validation errors.
- Keep one sequence associated with one performer/character initially; avoid
  introducing a multi-track editor before the single-performer workflow works.

### 5. Root movement and grounded stage

- Add screen-space root travel through captured/interpolated transforms first.
- Separately prototype a 2.5D grounded stage with a meaningful floor baseline
  and standing pose constraints, retaining camera-driven marionette mode.
- Do not present a moving root or decorative floor as realistic locomotion.

### 6. Procedural locomotion

- Only after grounded root movement is verified, add a deterministic gait,
  stance/swing foot targets, and IK-constrained stepping.
- Measure foot sliding and ground penetration in automated pose tests; test
  tracking-loss/recovery independently from playback.
- Defer gravity, general collision, and complex walking until the stage model
  demonstrates a need for them.

## Likely files

| Area                             | Files                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------ |
| Clean preview and recording      | `studio.html`, `src/main.js`, `src/style.css`, new `src/recording.js`, `src/music.js`      |
| Snapshot and interpolation model | new `src/animation.js`, `src/main.js`, `src/puppet.js` only if a renderer seam is required |
| Timeline and sequence files      | `studio.html`, `src/main.js`, `src/style.css`, `src/animation.js`                          |
| Grounded movement and gait       | `src/rig.js`, `src/puppet.js`, `src/main.js`, focused tests                                |
| Verification and docs            | `test/`, `checks/browser.js`, `docs/ARCHITECTURE.md`, `README.md`, `docs/README.md`        |

## Acceptance criteria

- Existing one- and two-hand camera manipulation, preview dots, imported
  characters, gesture cues, and marionette physics continue to work.
- Clean preview hides editing-only overlays while leaving tracking and
  simulation active.
- A browser-recorded and decoded video includes the rendered character and
  camera background when present, but no threads, markers, or diagnostics.
  Recording never requests microphone access and can run during tracking and
  animation playback.
- A captured structured pose restores the same root transform and controls;
  normalized data remains coherent after a stage resize.
- Keyframe playback starts and ends at the intended poses, scrubbing samples
  the same deterministic interpolation, and live input does not overwrite it.
- Sequence save/load rejects unsupported or malformed data explicitly and
  preserves valid snapshots.
- Ground-contact claims are made only after automated contact/sliding tests
  pass. Hand-tracking, simulated-camera, and physical-device results are
  reported separately.
- Responsive layouts are checked at 320, 768, 1024, and 1440 CSS pixels.
  Production build, lint, type checks, unit tests, and existing browser checks
  pass.

## Risks and trade-offs

| Risk                                                                                     | Impact                                                                | Mitigation                                                                                                                                           |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser codec/capture support differs.                                                   | Recording could fail or produce different containers across browsers. | Feature-detect `captureStream` and `MediaRecorder`, select a supported codec, and show actionable errors; test the actual encoded blob.              |
| WebGL canvas frames are not available to a second canvas in every browser/configuration. | Export may contain a blank or stale puppet layer.                     | Composite immediately after render, verify a decoded recording in the production browser check, and keep clean preview distinct from export success. |
| Tracking frames and rendering run on different schedules.                                | Recording could miss updates or affect responsiveness.                | Keep recording composition separate from the tracking worker; use a capped output rate and test with simultaneous fake-camera tracking.              |
| Interpolating endpoints can look mechanical.                                             | Users may mistake pose blending for natural locomotion.               | Preserve IK, label the workflow as pose animation, and make grounded gait a separate tested milestone.                                               |
| Existing imported models are runtime-only.                                               | A saved sequence cannot recreate a model that is no longer loaded.    | Store model identity and explain the requirement; do not silently substitute another character.                                                      |
| Two performers share one renderer but separate editing state.                            | Multi-actor keyframes would complicate sequencing and retiming.       | Start with one performer per sequence; revisit multi-track only after the single-track workflow is validated.                                        |

## Validation plan

1. Unit-test pose serialization, input validation, interpolation boundaries,
   angular wraparound, easing endpoints, and deterministic time sampling.
2. Exercise clean composition and recorder lifecycle in the existing simulated
   Chromium browser check. Decode the produced media and inspect that editing
   overlays are absent; fake camera footage is simulated evidence only.
3. Exercise snapshots, timeline controls, save/load, undo/redo, responsive
   layouts, and playback with no camera and with a simulated camera.
4. Re-run the existing one-/two-hand browser checks when a camera fixture is
   available. Clearly distinguish those fixture results from physical-device
   tests.
5. Run `npm run check`, `npm run test:browser`, and `npm run test:layout` as
   appropriate. Physical Android/iOS and webcam checks remain manual unless
   explicitly performed on those devices.

## Implementation status

- [x] Repository audit and implementation plan.
- [ ] Clean preview and video export (implemented; actual encoded-output validation is pending).
- [x] Structured pose snapshots and versioned sequence validation.
- [x] Deterministic keyframe playback and scrubbing.
- [ ] Timeline, undo/redo, and local save/load (implemented; sequence-file round-trip and browser integration validation are pending).
- [ ] Grounded root movement.
- [ ] Procedural locomotion and physical-device validation.

Work is on `feat/animation-story-studio`. Do not merge or deploy without user
approval.
