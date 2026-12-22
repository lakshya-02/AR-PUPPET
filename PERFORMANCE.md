# Performance notes

Windows, Node 25.4, Chrome 159 headless, Vite production preview on loopback, new page at 1366 × 768. A synthetic 800 × 540 Y4M loop with two stationary open hands entered Chrome's fake camera at 30 Hz. The same MediaPipe model and GPU-capable WebGL path ran with a guitarist and dancing partner. The fixture stays outside Git. Timing includes local test instrumentation. No camera sensor, speaker, phone, network simulation or real performer was measured.

| Observation                                                 | Original studio entry | Release candidate |
| ----------------------------------------------------------- | --------------------: | ----------------: |
| Entry load observation after navigation                     |              471.3 ms |          117.9 ms |
| Decoded resource entries at that point                      |         698,633 bytes |     269,881 bytes |
| First studio frame by rAF timestamp from its own navigation |              442.1 ms |          400.6 ms |
| Worker creation to model ready                              |              710.2 ms |          689.6 ms |
| Four cue clicks to next indexed draw submission             |            1.2–5.1 ms |        3.8–4.5 ms |
| Four Strum clicks to first audio scheduling call            |            0.4–2.4 ms |        0.4–2.4 ms |
| Sampled render rate                                         |       129.9–130.1 FPS |   124.9–130.6 FPS |
| Tracking updates                                            |           about 30 Hz |      29.0–30.2 Hz |
| p95 frame intervals by 5 s window                           |            8.2–8.3 ms |        8.1–8.4 ms |
| Mean spring CPU per sampled draw                            |        0.006–0.008 ms |    0.002–0.010 ms |
| Indexed draws, first solo / sampled duo                     |             120 / 154 |         120 / 154 |
| Sampled JS heap, decimal MB                                 |           22.61–26.82 |       24.08–30.91 |

Entry now opens the poster. Studio timing excludes the user's decision to launch and the previous navigation. Resource entries exclude the HTML document and are decoded, not wire bytes. Values are single observations on development hardware during the upgrade, before final copy and formatting. The baseline sampled two five-second windows and the candidate twelve after warmup. FPS, tracking Hz and physics come from one-second overlay snapshots at the window boundaries. Heap ended at 24.08 MB without forced collection. This is a short soak, insufficient to rule out slow leaks. Draw calls proxy GPU work. GPU memory and presentation time were unavailable. Button proxies exclude camera, physical gesture recognition, display scanout and audio hardware. Sensor-to-screen and gesture-to-speaker latency remain device checks.

## Decisions and reproduction

The measurable win is less work on first visit. Three.js remains in a large studio bundle, about 635 KB minified, flagged by Vite. The importer is a separate chunk. Model and runtime start only on camera request. Idle preview stops drawing when settled. Avoided changes to the already inexpensive fixed-step integrator. Performance caps DPR at 1 and turns off shadow rendering. High Quality caps at 1.5 with solo shadows. Auto reduces quality above 23 ms average over 1.5 seconds and recovers below 17.5 ms over five seconds, ignoring long gaps. Duo always omits shadow maps.

Build, set PUPPET_CAMERA to a two-hand Y4M test file, then run `node checks/profile.js` with Chrome installed. Repeat across devices and compare multiple runs before inferring small changes. See [device checklist](docs/DEVICES.md).
