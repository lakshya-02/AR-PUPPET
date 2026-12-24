# Real-device release checklist

Record build, browser and OS, camera type, display refresh, resolution, quality setting, lighting and results. Use consenting participants. Keep frames and landmarks out of issue reports.

- [ ] Test a physical desktop webcam in current Chrome, Firefox and Safari where available. Deny, retry, occupy and disconnect the device. Confirm its indicator turns off on Stop, tab hide and navigation.
- [ ] Test Android Chrome and iOS Safari on HTTPS. Switch front/rear, rotate both ways, check cutouts, touch precision, background/resume and thermal behavior for at least 20 minutes.
- [ ] Calibrate each hand separately. Check all five endpoints, handedness and mirror alignment near crop edges in portrait and landscape. Move through bright, dim and backlit scenes.
- [ ] In Duo, cross wrists slowly and rapidly, overlap, hide one or both hands and re-enter on opposite sides. Record swaps, fade behavior and any neutral-pose jumps. Verify recalibration.
- [ ] Measure actual movement to display with an external timing method. Compare Auto, Performance and High Quality under thermal load. Log render and tracking rates separately.
- [ ] Verify guitar attack, cooldown, pinch, rearming, plucked notes, speaker latency and audio interruptions with real hands. Test accompaniment and mute. Check Stop silences everything.
- [ ] Replace trusted textured models repeatedly. Check GPU usage, responsiveness, recovery from resource pressure and invalid imports.
- [ ] Review keyboard, zoom, forced colors, VoiceOver and TalkBack, including permission recovery and expanded stage. Verify privacy controls and same-origin requests on the published URL.

## iOS/iPadOS tracking diagnostics

If the camera preview opens but puppets do not respond, tap **Tracking info** on the stage. The overlay shows local tracker Hz, input source (canvas or direct video), callback loop (rVFC or RAF), video dimensions and readiness, raw and usable hand counts, and tracked seats. If camera/model startup fails, the last diagnostic stays available behind the same button. Copy only these text counters and the browser/OS version; never send camera frames, device IDs, or raw landmarks.

Interpretation:

- Zero Hz with a live, playing video: frame scheduling, source readiness, or inference has stalled.
- Nonzero Hz and zero raw hands: inference is running, but the model has not returned hands for that source.
- Raw hands above zero but fewer usable hands: the measured pose did not pass the existing shape checks.
- Usable hands but no control: inspect calibration, render state, and the interval between valid observations.

For an optional local regression using a consenting or synthetic two-hand Y4M fixture and a PNG from the same fixture, build first and run `node checks/ios-tracking.js` with `PUPPET_CAMERA` and `PUPPET_HAND_IMAGE` set to their absolute paths. This exercises the actual MediaPipe model on Chromium desktop, Android and iOS user-agent profiles, injected stalled-frame metadata, restart and mode/viewport changes. Playwright WebKit on Windows can exercise the real WASM model on a fixture image, but does not expose native iOS camera capture; a physical iPad/iPhone Safari and Chrome test remains required. Fixtures stay local and should not be committed.

### Physical verification — 24 December 2026

The tracking repair is implemented in `7f350d7` and was served by the production Vercel build `dpl_DT5fDYrafW1nYHqFaXpMzKXdiczG`. Lakshya confirmed successful live hand tracking on both his physical iPad and iPhone 14 during a call after the deployment. This verifies the reported no-hand tracking symptom is resolved on those devices. Exact browser versions, front/rear camera variants and long-duration thermal tests were not recorded; the broader device checklist above remains open. No failing device trace was captured before the repair, so the precise triggering failure is not established.
