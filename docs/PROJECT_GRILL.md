# Puppet Studio: project initialization, scope reset and engineering grill

**Decision:** Freeze feature expansion. Make the existing browser marionette studio reliable, understandable and enjoyable before adding another capability. This document is the release contract for human and AI contributors, not a marketing spec.

## 1. Project identity

**One sentence:** Puppet Studio lets a creator move an original virtual marionette with their hands, create pose-based movement and short performances, and record a clean clip without learning a full animation suite.

- Primary audience: creators, storytellers, educators and curious players exploring hand-controlled animation.
- Core session: open studio → choose a mode/character → try the controls (camera optional) → perform or capture poses → preview cleanly → save a clip or sequence.
- Distinctive result: recognizable puppet gestures, believable suspension and a usable recording, not a collection of disconnected demonstrations.
- The product runs in a browser: Vite + vanilla JS, Three.js/WebGL 2, a local MediaPipe hand tracker, Web Audio and browser-native recording. No app backend, account, database, AI API or subscription is required for the core path.

## 2. Mode and cast contract

These are the intended roles. A fresh mode selection must be checked against the actual local build; do not claim every row is already verified.

| Mode   | Entry experience                                                     | Purpose                                                                                                |
| ------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Solo   | Street Star, the mascot; other characters selectable                 | Learn and control one puppet.                                                                          |
| Duo    | Kathputli + Folk Dancer by default                                   | Two independent hand-controlled performers.                                                            |
| Music  | Guitarist only, one performer                                        | Play synthesized guitar and demonstrate expressive instrument motion. No second generic dance partner. |
| Circus | One Jester by default, automatic juggling, optional character change | A short circus act with curtains, lighting and cues.                                                   |

Jester has an explicit **Juggle** toggle (three rendered balls, alternating-hand throws and catches); Robot has an explicit **Robot dance** toggle (held poses and short servo-like transitions). These are optional acts, not new modes. Manual fingertip mapping remains intact. Preserve the Kathputli/Folk Dancer identity and Street Star mascot. Keep advanced motion ranges, remapping and import controls secondary; a beginner must not need them to complete a first clip.

Optional local English voice cues are only Wave, Bow, Jump and Nod. They are click-to-listen, short and cancelable; when unavailable, buttons work. No open-ended conversation, background microphone, cloud fallback, voice assistant or character chat.

## 3. What exists vs what we have actually proved

| Area               | Existing implementation                                                                                                                                              | Boundary / remaining evidence                                                                                                                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hand control       | `src/tracking.js`, `src/hands.js`, `src/capture.js`: calibrated five-fingertip control, handedness/mirror, loss and recovery; worker inference and draggable preview | Real crossed hands, varied lighting, rear camera and mobile thermal behavior still need hardware tests.                                                                                                                                                           |
| Rig and suspension | `src/physics.js`, `src/rig.js`, `src/puppet.js`: fixed 120 Hz spring steps, bounded inertia, damped pendulum and reach-limited IK                                    | A screen-space hanging marionette with rendered 3D geometry, not metric world reconstruction, rigid-body collision or full 3D locomotion. A falling hand can produce a bounded drop/follow-through; doll remains suspended, not disconnected or in true freefall. |
| Performance        | `src/performance.js`, `src/music.js`: procedural gestures, dance, synthesized guitar, character acts                                                                 | Juggling is procedural choreography attached to the solved hands, not tracked physical ball dynamics. Robot routine is a timed act, not motor simulation. Test genuine player timing and actual guitar audio/video synchronization.                               |
| Pose editor        | `src/animation.js`: versioned snapshots, eased interpolation, scrub, undo/redo, local JSON                                                                           | Not automatic motion capture or a multitrack animation package. Specialist acts are live routines; a pose snapshot does not save an entire juggling or music performance.                                                                                         |
| Recording          | `src/recording.js`: canvas composite + MediaRecorder, camera/puppet layers, optional synthesized sound; no recorded microphone                                       | Browsers choose codecs and capture capabilities. Decode a real downloaded take; check guide exclusion and sound. No universal MP4 or Safari guarantee.                                                                                                            |
| Voice              | `src/voice.js`: explicit on-device SpeechRecognition support check, fixed command parser, short listening window                                                     | Requires supported language pack/browser and permission; must never silently switch to remote recognition. Unit/mock tests are not real microphone evidence.                                                                                                      |

Earlier Jester/Robot integration passed 55 unit tests, format, lint, typecheck, build and fake-device Chrome checks, with Chromium layout passing. The cross-browser layout run was blocked by a missing Firefox executable. Later local changes (voice, cast/suspension) invalidate any claim that this earlier count certifies the final checkout. Rerun the release gates below and record the final result with the commit/build identity. The public website must be verified separately after the owner deploys; an updated checkout is not a deployed release.

## 4. Mistakes to stop repeating

1. **Feature drift before a core workflow was settled.** Too many modes, toggles, gesture paths and unrelated assistant ideas make the first session hard to understand. Give each of the existing four modes one job.
2. **Calling attractive effects complete without physical evidence.** A fixed-step integration test, simulated camera and model screenshot establish different things. Keep FPS, inference rate, physical latency and subjective game feel separate.
3. **Treating all AI-generated changes as improvements.** Earlier changes exposed hard IK reach plateaus, frame-rate-dependent motion, oversized control panels and inconsistent state at mode changes. Specify a reproducible problem and acceptance criterion first.
4. **Overclaiming animation or physics.** Pose blending is useful but not walking, collision or automatic performance generation. Do not add features to justify a label.
5. **Confusing a generated video with product footage.** The concept advertisement is a visualization. The website needs a genuine recording of hand input to puppet movement and the clean clip result, even if it looks less cinematic.

## 5. Priorities and directions to close

### Must ship

- Finish the cast contract and simplify the entry path; remove confusing duplicate controls, retain discoverable stop/reset.
- Preserve tracking identity, finger mapping, suspension settling and exact marker alignment across orientation, mode and character changes.
- Make recording and sequence save/load useful and predictable. Check one real take from each relevant mode.
- Verify camera, synthesized guitar, optional voice cues, accessibility, responsive layout and permission failure/recovery. Publish only evidenced capabilities.

### Should improve after core passes

- Better beginner explanations, representative real captures, clear names for specialty actions, smaller mobile interaction surfaces.
- If testing shows a need, tune existing spring/IK parameters against recorded inputs and measurable response targets. Do not restart the renderer or replace the tracker merely to obtain prettier screenshots.

### Close or defer

- Close the voice-to-voice AI companion, persistent assistant, chatbot, conversation memory, Metro Lotus-style side project and external AI API integration for this release. Fixed command cues are the whole speech scope.
- Defer new modes, extra characters, multiplayer/cloud accounts, backend persistence, rig engine replacement, physics engines/true collisions, automatic long-form generation, or additional paid media generation. They require a separate problem statement and owner approval after release.
- Git: `feat/animation-story-studio` is already an ancestor of both local and remote main (verified via merge-base). Stop using it as a parallel ongoing product direction. Review its open state before optional deletion; do not delete branches, commit pending work, push or deploy automatically. Keep a single reviewed main as source of truth.

## 6. Grill before writing another prompt

| Question                                                                          | Defensible answer / evidence to obtain                                                                                                                                 |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What can someone make in their first minute?                                      | Show a puppet movement and a clean short take. Time a new user; if they hunt for controls, fix the interface.                                                          |
| Why local-first?                                                                  | Frames, movement and synth stay on the device; static deployment is sufficient. Prove no app network upload and that navigation stops streams.                         |
| How do palm orientation and aspect ratio map to the puppet?                       | Explain palm-relative normalization, coordinate projection, mirror, exact fingertip markers and screen-space rig. Demonstrate on two aspect ratios.                    |
| Why are there spring and IK layers?                                               | Springs provide bounded lag and settling; IK preserves limb lengths. They do not enforce physical ground collision. Point to tests for 30–144 Hz parity and reach.     |
| How are two hands assigned through occlusion?                                     | Prediction and handedness support assignment; ambiguous crossings may still swap. Test on two physical hands; don't promise perfect tracking.                          |
| How can a recorded take omit strings?                                             | SVG/DOM editor overlays are not compositor inputs; camera and rendered scene are. Verify a decoded video rather than just a preview.                                   |
| What happens on a denied camera/mic, unavailable voice model or invalid sequence? | The app must remain operable in preview and show actionable recovery, with a button fallback and no cloud voice retry.                                                 |
| Why is Music not another Duo?                                                     | It is one performer's instrument interaction. If a second performer helps a story, Duo owns that use case.                                                             |
| Does the project need an LLM?                                                     | No. MediaPipe inference, explicit commands and deterministic choreography serve the current task. Add AI only when a concrete user need cannot be served by this core. |

## 7. Release acceptance checklist

- [ ] Run `npm run check` (format, lint, typecheck, all unit tests, build), then `npm run test:browser` with fake device; save results and final SHA.
- [ ] Run layout on installed browsers; record missing engines explicitly. Verify narrow phone and desktop width, keyboard navigation, readable focus and labels, reduced motion and responsive expanded stage.
- [ ] Real webcam, no-camera preview, camera permission denial/retry, disconnect, tab hide/resume, portrait/landscape and mirror tests. Calibrate both hands; check smooth hanging transitions and string anchor alignment.
- [ ] Verify mode default casts, no extra Music performer, mode-preserved configuration only where intended, specialty/voice stops on selection, reset or timeline playback, and no stray props/audio.
- [ ] Real guitar strum/pick/chord, mute/stop, optional local voice setup and one command; no microphone use for recording. Confirm buttons still work on unsupported browsers.
- [ ] Capture a real 10–15 second local take; decode downloaded file, inspect markers absent and actor motion present, check audio when enabled. Save/load pose JSON and replay, verify error for malformed input.
- [ ] Review privacy/network behavior, license/asset attribution, actual public build after owner deployment, and report remaining device-specific limitations. Record browser, OS, build and conditions using [DEVICES.md](DEVICES.md).

**Gate:** If a criterion fails, fix the smallest evidenced cause; do not add another feature to compensate. Keep a before/after recording and test result for every change to motion. Stop when the core experience meets the acceptance criteria and the owner can explain it confidently.
