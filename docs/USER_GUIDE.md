# Puppet Studio user guide

Start with the [project overview](../README.md) or [open the studio](https://ar-puppet.vercel.app/studio.html).

## Run locally

Use Node.js 22.12+ and npm, with a current WebGL 2 browser. From the project directory run

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite, normally http://localhost:5173/. The page needs a server, so opening index.html directly will not work. For a phone, serve the production build at the root of a trusted HTTPS origin accessible from the phone. A plain HTTP LAN address generally blocks camera access.

## Play

1. Choose **Launch Studio**. With the camera off, drag a dot with a mouse or touch. You can also Tab to a dot and use the arrow keys. The preview starts with one knee raised.
2. Choose **Start camera** and allow camera access. Keep one relaxed open hand in good light with the entire wrist and all fingertips visible. Hold still for five good frames to set neutral automatically. An upright hand keeps a visibly sized puppet near the palm, even if the wrist or thumb is low in the image. Turning the hand horizontal releases the suspension into a deeper free hang, with the strings still attached. Forward tilt changes Auto motion tuning without forcing an otherwise upright hand into the lower placement.
3. When the status reads **Tracking hand**, spread or curl individual fingers. Move closer to enlarge the puppet, or rotate the hand in the image plane to tilt it.
4. To re-center the motion, hold the desired open pose and choose **Calibrate pose**. The button is disabled without a usable open hand. Start a new session to clear calibration.
5. Choose **Stop camera** to release all camera tracks, terminate the worker and restore the preview. If the stage is expanded, exit with its upper-right button or Escape first.

Use the sun or moon to switch between Light and Dark. The theme persists. On devices with multiple cameras, Puppet Studio prefers a labeled webcam when available. After starting, use **Camera source** in the header to choose a specific device; the stage's camera switch beside Expand still toggles front and rear cameras. Front mirrors by default and rear does not. Change each under Advanced settings. Hold an open hand again when the lens changes. Hiding the page releases video and sound. Quality defaults to Auto. Performance lowers resolution and drops shadows. High Quality favors sharpness.

## Perform a show

| Mode  | Quick start                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------------- |
| Solo  | Either hand drives Street Star.                                                                                                 |
| Music | Either hand drives Guitarist. Move any finger to play the melody.                                                               |
| Duo   | Left hand drives Kathputli; right hand drives Folk Dancer. Both start in Auto dance. Use A/B to edit each performer's settings. |

The cast is fixed to each mode. Calibration, motion and finger assignments belong to the selected performer. Camera, backdrop, audio output and visibility are shared. A change between one and two hands starts fresh calibration; open both hands and let them settle.

- **Manual** leaves movement to your fingers and physics. **Dance** and **Walk** add movement to your current input. **Dance together** uses the same beat for both puppets. Return to Manual to stop the assistance.
- **Story gestures** offers Wave, Bow, Jump and Nod. For hands-free cues turn on **Recognize gestures**. Fold your pinky to jump, ring and pinky to wave, index and middle to nod, or all four fingers to bow. Reopen to rearm. Keep recognition off while playing guitar to avoid overlapping cues. On supported browsers, enable offline English if requested, then click **Voice cue (English)** and say Wave, Bow, Jump or Nod. Listening is local and one-shot: allow microphone access if prompted, wait for the listening status, then say one exact word. The listening window lasts seven seconds after startup; startup itself times out after twelve seconds. It is unavailable during recording or pose playback. The gesture buttons are always the fallback.
- **Folk stage** controls curtains, floor and warm light separately. **Audio** includes volume, mute and optional manual accompaniment. In Duo, Auto dance starts local folk backing when both performers are tracked and calibrated, both use Auto dance, and sound is enabled. It stops when either loses tracking, you mute, or you leave Duo. Stop camera closes the audio context, clears accompaniment and returns the cast to manual preview.
- **Motion style** defaults to Auto: calibrate an open upright palm, then tilt it sideways or toward the camera to move continuously from Classic Wooden Marionette through Natural Swing to Loose Ragdoll. Camera-off Auto uses each character’s tuned Classic control. The Guitarist keeps instrument-specific controls while Auto changes the puppet’s hanging movement. Select any of the three styles manually for direct tuning. The fixed-step spring model gives the body weighted sag and damped sway beneath moving hand controls; it is not a full rigid-body simulation. Adjust intensity, weight, spring stiffness, damping, gravity, string elasticity and jiggle under **Advanced settings**. All values are relative. Lower damping permits longer oscillation. More stiffness settles faster. Zero intensity bypasses spring displacement. Ragdoll stays constrained.

## Play the guitar

Choose Music, then allow sound. The instrument holds both hands in playing position. Your other strings still drive the head and feet. Open your hand between strokes.

| Gesture                          | Response                                         |
| -------------------------------- | ------------------------------------------------ |
| Move any finger in any direction | Play the next note of a repeating guitar melody. |
| Gently rotate your palm          | Play the next note of the same melody.           |
| Hold still                       | Stay silent until you move again.                |

Easy play is enabled by default. Any deliberate finger movement, including reversing direction, advances a tune through the chord tones of C, G, Am and F. No music knowledge or manual buttons are required. In **Advanced settings → Guitar tuning**, turn **Assisted chords** off to select a chord yourself, flick your index finger downward to strum, curl middle, ring or pinky to pick separate notes, or pinch thumb and index to change chords. Finger sensitivity adjusts how much motion is needed. Select Music or Guitarist, then move your fingers or drag the preview dots to perform. If the browser has suspended sound, tap Music or a finger marker to enable it. The guitar assignment uses physical fingers independently of string remapping.

## Default strings

| Finger | MediaPipe tip | Color  | Puppet endpoint |
| ------ | ------------: | ------ | --------------- |
| Thumb  |             4 | Coral  | Left hand       |
| Index  |             8 | Orange | Left foot       |
| Middle |            12 | Purple | Head            |
| Ring   |            16 | Blue   | Right foot      |
| Pinky  |            20 | Green  | Right hand      |

Left and right refer to the puppet in the camera-off preview. The rig reflects with the hand so the thumb and pinky stay on the outside. **Mirror camera** flips video, rig and markers together without changing calibration. Each mapping dropdown swaps two assignments to keep one finger per endpoint. **Show strings** hides or restores the lines and attachment points while leaving fingertip markers visible.

Increase **Sensitivity** for more travel. Lower **Smoothing** for faster response, or raise it for a steadier pose. **Show markers** toggles the dots independently. **Reset controls** returns to Music, restores the default cast and settings and stops sound.

## How it works

- `src/main.js` coordinates the camera, controls, performer state and a shared render loop. `src/landmarks.js` runs inference off the UI thread, preferring GPU with CPU fallback at initialization. Capture uses new video frames when supported. The render loop can advance physics between results.
- `src/hands.js` matches raw handedness, palm orientation and predicted position before mirroring. Each performer owns a tracker, neutral pose and velocity history.
- `src/physics.js` integrates fixed 1/120-second spring steps with capped catch-up, speed and displacement. Movement of the palm adds inertia. `src/performance.js` mixes beat and gesture offsets with the simulated pose. Bounded two-link IK keeps joints connected. No external rigid-body engine is needed.
- `src/music.js` detects threshold crossings with hysteresis and a 115 ms cooldown. A Karplus–Strong delay loop synthesizes notes locally. Web Audio schedules individual strings 14 ms apart. The same event drives the wrist stroke and the current chord sets fret position.
- **Animate from poses** in the studio. Capture structured puppet poses, move the puppet, then capture another. The timeline eases between root transforms and controls while the existing IK keeps limb lengths constrained. Sequences export as local JSON files; this is pose interpolation, not grounded walking.
- **Record a clean take** from the stage. Clean preview hides editing threads and markers; recording composites the camera and puppet canvas without the editor UI. Stop the take, then download the video. Active stage sound, including Duo backing, may be included; microphone audio is never recorded. If you share a video with the Duo backing track, include the [copyable music attribution](../public/licenses/duo-folk-audio.txt) in the caption or credits.
- **Debug overlay** reports draws per second, inference results per second, hand count, average spring CPU time per draw, handedness score, gesture or assistance state and guitar hit counts. Side confidence measures the left/right classification. It does not measure joint accuracy. Idle previews may show zero FPS.

## Tracking and privacy

- A worker runs [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js) in video mode. It accepts one frame at a time, skipping stale frames. Detection, presence and tracking confidence thresholds are 0.62, 0.58 and 0.55.
- The app serves the [float16 model, version 1](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) from `public/hand_landmarker.task`. Vite bundles the WebAssembly runtime and Inter font from npm. Camera frames, pose snapshots, and user-started video composition are processed in the browser. Saved sequences contain puppet controls and stage positions, not camera frames or raw hand landmarks. Video and sequence files are offered as local downloads; nothing is uploaded. Optional voice commands require a separate click and on-device speech recognition; neither microphone audio nor speech transcripts are saved or uploaded.
- `src/tracking.js` converts landmarks to source pixels, derives a wrist-to-knuckles axis and a scale from palm width and length, and measures the tips in that frame. The filter uses elapsed time and the shortest rotation. It subtracts the calibrated pose with a radial dead zone of 0.032 palm units. The same centered cover crop is used for video and overlay.
- `src/rig.js` solves each elbow and knee as a two-bone chain with bounded reach. Head motion also influences torso lean. `src/puppet.js` renders the model on a transparent canvas. The strings end at the rendered attachment points.
- On detection loss the last pose holds for 150 ms on normal frame cadence (up to 320 ms at slower valid camera cadence), then fades over 320 ms. A brief interruption blends back toward the hand. A longer loss allows the anchor to reset while hidden. Switching hand orientation across the palm plane or changing camera resolution may require a fresh open pose.

## Checks

```sh
npm run check
npm audit
npx playwright install firefox webkit
npm run test:browser
npm run test:layout
npm run preview
```

Node’s built-in test runner uses synthetic 21-point hands for mapping, independent joints, crop, mirroring, calibration, dead zone, invalid hands, rotation wraparound, tracking loss and recovery. It also checks bone lengths at reach limits. Vite writes the static app to `dist/`.

Additional tests cover two-hand crossing and loss, spring stability, costumes, segmented imports, gestures and sound. The Playwright check runs the production build in Chrome with a simulated camera. It verifies responsive layouts, controls, audio buffer scheduling, permissions and camera/audio cleanup. With Chrome installed, run the commands above in order. To use a different Playwright browser channel set `PUPPET_BROWSER`. To include real model detection on a fixture, set `PUPPET_CAMERA` to the absolute path of a looping Y4M video containing two stationary, fully visible open hands.

To smoke-test on hardware, hold an open hand, check all five marker centers, bend each finger separately, swap two mappings, toggle the mirror and check alignment again. Move the hand out of frame, return, then test two-hand crossings, chord changes, sound timing and switching back from Duo to a single Guitarist. Stop and check the camera indicator.

## Browser support and publishing

Interactive previews were exercised with desktop Chrome, Playwright Firefox and Playwright WebKit. Automated camera testing uses simulated input in Chrome. A WebKit test does not verify Safari hardware. See the [device checklist](DEVICES.md). The layout check includes axe-core and keyboard exercises. Set SCREENSHOTS=1 to refresh the [captured views](screens/).

The build is two static pages. Serve dist at the HTTPS root with the headers in vercel.json. See [deployment and rollback](DEPLOYMENT.md) for Vercel CLI steps, cost and health checks. No backend or API credentials are required. The camera worker requests its assets from the same origin. See [security and privacy](../SECURITY.md) for MediaPipe's metrics disclosure and the network policy.

## Rights and assets

Puppet Studio’s original source code is available under the [PolyForm Noncommercial License 1.0.0](../LICENSE). Commercial use requires separate permission. This license applies only to the original source code. It does not cover the generated demo video, model weights, trademarks, third-party assets or other non-code media. The existing third-party notices remain in effect. The [Duo field recording](../public/licenses/duo-folk-audio.txt) remains under CC BY 4.0. The character geometry, clothing, guitar synthesis, mark and stage visuals are original to this app. The landing artwork and social preview were captured from it.

Third-party terms are preserved for [Three.js, MIT](../public/licenses/three.txt), [Inter, OFL](../public/licenses/inter.txt), [MediaPipe Tasks, Apache 2.0](../public/licenses/mediapipe.txt) and [its notices](../public/licenses/mediapipe-notice.txt). The Google hand landmark bundle linked above has SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`. The [MediaPipe issue assignee confirmed redistribution of task bundles and model weights](https://github.com/google-ai-edge/mediapipe/issues/6438#issuecomment-7835560890). The original bundle is unchanged. No separate license is asserted here for those weights.

## Limits and troubleshooting

- This is a screen-space overlay with a 3D character. The palm controls position, scale and in-plane rotation. There is no scene depth, hand occlusion or full 3D wrist reconstruction. Fingers that overlap, move directly toward the camera or leave the frame may be ambiguous. Extreme poses can intersect the body.
- Keep one or two open palms facing the lens. Severe occlusion, reversed camera drivers or ambiguous handedness can interrupt identity assignment. If tracking stalls, back up enough to show the whole hand and spread the fingers. The stage crops the video to fill the viewport.
- Model startup and inference speed depend on the device. Use a current browser with WebGL 2, WebAssembly, module workers and OffscreenCanvas. If permission was denied, allow camera access in site settings. If the camera is busy, close other camera apps.
