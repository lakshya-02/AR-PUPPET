# Puppet Studio documentation

This folder is the technical documentation for Puppet Studio, a browser-based AR
marionette theatre. The [root README](../README.md) is the player-facing guide.
These documents describe how the project is built, how each module behaves, and
how to test and extend it.

## Start here

- [Architecture and module responsibilities](../ARCHITECTURE.md)
- [Controls and gestures](../README.md#perform-a-show)
- [Import rig](../README.md#import-a-character)
- [Tests](../README.md#checks) and [device validation](DEVICES.md)
- [Audit](../AUDIT.md), [security](../SECURITY.md) and [performance](../PERFORMANCE.md)
- [Build, deployment and rollback](../DEPLOYMENT.md)
- [Captured screens](screens/)

## Project at a glance

| Item               | Value                                                                    |
| ------------------ | ------------------------------------------------------------------------ |
| App name           | Puppet Studio (`puppet-studio`), version 1.0.0                           |
| Type               | Two static entries, no application server                                |
| Entry point        | `index.html` → `studio.html` → `src/main.js`                             |
| Runtime            | Vanilla ES modules in the browser                                        |
| Build tool         | Vite 8 (`npm run dev`, `npm run build`)                                  |
| 3D                 | Three.js 0.188 (WebGL 2, orthographic stage camera)                      |
| Hand tracking      | MediaPipe Tasks Vision 1.5, `HandLandmarker`, 21 landmarks per hand      |
| Audio              | Web Audio API, Karplus–Strong plucked strings synthesized in-browser     |
| Tests              | `node:test` unit tests + a Playwright production-build check             |
| Node requirement   | Node.js 22.12 or newer (per the root README)                             |
| Camera requirement | Secure context (HTTPS or `localhost`) plus a WebGL 2 browser             |
| Persistence        | Theme preference; sequences and recordings are explicit local downloads. |
| Network at runtime | Same-origin static assets on demand                                      |

## Documentation conventions

- Paths are relative to the repository root unless stated otherwise.
- **Preview** means the camera is off and the five draggable dots drive the rig.
- **Live** means a camera session is running and hand tracking is driving the rig.
- **Clean preview** hides editor overlays. A stage recording composites only
  camera video and the puppet canvas; it does not record the editor DOM.
- **Performer** means one of the two slots, A (`index 0`) or B (`index 1`).
- **Endpoint** means one of the five string targets: left hand, left foot, head,
  right foot, right hand.
- Timings are in milliseconds unless marked otherwise. Stage lengths are in CSS
  pixels unless marked as world units (1 world unit = 100 CSS pixels).

## Keeping docs true

The source of truth is always the code. If behavior and documentation disagree,
trust the code, then update the relevant document in the same change. The most
volatile values live in a few places:

- Tracking thresholds and loss timings: `src/tracking.js`
- Confidence thresholds and model path: `src/landmarks.js`
- Physics presets and ranges: `src/physics.js`
- Character profiles and gesture thresholds: `src/performance.js`
- Chord voicings and guitar thresholds: `src/music.js`
- Import part names and size limit: `src/import.js`
