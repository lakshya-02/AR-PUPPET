# Puppet Studio release audit

## Direction

- Product — a local camera stage with a hands-on rehearsal mode.
- Character — theatre posters and precise instrument controls.
- World — a midnight red proscenium or a blue paper cutout stage.
- Moments — meet the cast, rehearse, allow the camera, perform.
- Signature — five colored control points suspended above an actual rendered puppet.

## A · Baseline

Inspected the uncommitted main working tree, npm graph and lock, Vite config, assets, source, tests and docs. No existing commit or backend. All four direct dependencies used. Local baseline passed 17 tests, production build and simulated-camera Chrome integration. npm audit returned zero reported vulnerabilities. See [measurements](PERFORMANCE.md).

| Risk   | Evidence in original tree                                                                                                                                                     | Decision                                                                       |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| High   | import.js limited file bytes but parsed arbitrary scenes before checking names. External blob references, deeply nested graphs and excessive decoded resources were possible. | Bound decoded work before GLTFLoader, reject extensions and outside resources. |
| High   | No production header config or framing policy for a camera surface.                                                                                                           | Deliver restrictive headers and exercise them on preview.                      |
| Medium | main.js allowed delayed imports to override newer selections, camera access could outlive a hidden page and worker startup had no deadline.                                   | Invalidate stale work, release tracks and sound, add recovery.                 |
| Medium | WebGL context loss had no recovery UI. Shadow cost fixed across devices.                                                                                                      | Restore on event and adapt resolution and shadow budget.                       |
| Medium | First page directly loaded the entire studio, no onboarding outside Help, single style and no camera chooser.                                                                 | Separate static entry, add themes and position guidance and device preference. |
| Medium | No CI, secret check, production deployment or rollback path. Browser check only targeted Chrome.                                                                              | Add repeatable local and hosted gates.                                         |
| Low    | Constant HTML insertion, raw error logging and dormant solo multi-hand selection despite worker limit of one.                                                                 | Use DOM creation, scoped errors and remove dead path.                          |
| Medium | Real hands, audio output and phones unverified.                                                                                                                               | Retain device release gate.                                                    |

## B · Boundaries

Static app retained. No remote API, accounts, uploads or persistence of performances. Only theme choice needs storage. See [architecture](ARCHITECTURE.md).
The high-risk importer issue is addressed within a deliberately narrow glTF subset. Binary and JSON fixtures load. Tests reject oversized, incomplete, cyclic, unsupported and external data before a usable scene is produced. The framing and script policy is configured for the application and worker and exercised on local preview. Its effectiveness on a public host remains a release gate.

## C and D · Presentation and interaction

Implemented both static entries, browser-native theme persistence, camera direction, accessible controls, keyboard rehearsal and a distraction-free stage. All six characters were reviewed as actual renders. Updated guitar attachment and the Jester and Robot string anchors. Fixed a clipped physics preset, narrow landscape mode spacing and error/chord overlay collision. Captures cover [light](docs/screens/landing-light.jpg) and [dark](docs/screens/landing-dark.jpg) entry, [light](docs/screens/solo-light.jpg) and [dark](docs/screens/solo-dark.jpg) studio, [Duo](docs/screens/duo.jpg), [Theatre](docs/screens/theatre.jpg), [Music](docs/screens/music.jpg), [phone](docs/screens/studio-mobile.jpg), [landscape](docs/screens/landscape.jpg), [permission](docs/screens/permission.jpg) and [invalid import](docs/screens/import-error.jpg).

## E and F · Reliability and validation

- Resolved stale imports, late camera streams, background resources and worker stalls with cancellation and explicit ownership. Tested denied, missing and busy camera, unavailable rear camera, simulated audio failure, failed model fetch, context loss and recovery, repeated starts, late grants, rapid mode changes and character replacement.
- Replaced constant HTML assembly with DOM construction, removed a redundant solo branch, separated frame capture from the UI and added typed boundary checks. Three.js remains the main bundle cost. See [timings](PERFORMANCE.md).
- Clean npm install, formatting, lint, strict checks on selected JS modules, all 20 Node tests and production build passed locally. No reported npm vulnerabilities. No unexpected console errors in the Chrome camera check. Both the standard simulated stream and two-hand fixture passed in Chrome.
- Interactive preview checks passed in Chrome 159, Firefox 162.0.1 and WebKit 27.2 on Windows. Viewports included 320 × 640, 390 × 844, 768 × 1024, 844 × 390 and 1366 × 768. No physical phone or webcam was used.
- Axe-core WCAG A/AA tagged checks returned zero violations in the sampled Chrome views. Tab order reached the mode buttons, theme, Help, camera and named fingertip buttons. Enter opened help, Escape returned focus and arrows moved markers. This is a partial accessibility review.
- A clean install initially encountered a Windows file lock from the local preview. Stopping the preview allowed npm ci to complete. The audio cleanup test double now returns a promise like AudioContext.close.

## G and H · Delivery and remaining gates

GitHub origin is configured. CI uses a clean npm install, Gitleaks, dependency audit, style, lint, type, test, build and Playwright jobs. Production configuration matched the applicable fields in the Vercel JSON schema. The test build generated canonical and absolute image URLs with a valid origin and rejected a non-HTTPS override. Gitleaks checked the build and release source. The owner authorized public source publication and free-tier hosting. The Vercel scope was verified as Hobby. The [MediaPipe project response](https://github.com/google-ai-edge/mediapipe/issues/6438#issuecomment-7835560890) explicitly covers redistribution of task bundles and weights.

| Severity | Open item                                                                                           | Gate                                                                                   |
| -------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Critical | No known unresolved finding in the reviewed scope                                                   | Continue dependency and host review.                                                   |
| Medium   | Physical camera latency, fast crossings, occlusion, speaker response and phone thermals             | Complete [hardware checks](docs/DEVICES.md) before broad release.                      |
| Medium   | Parser and decoder work still occurs locally, hardware and assistive technology coverage incomplete | Import trusted files only. Validate representative textured assets and screen readers. |
| Low      | Studio JS exceeds Vite's advisory threshold                                                         | Kept off the landing page. Revisit if measured mobile startup is slow.                 |

## Published candidate

[The public site](https://ar-puppet.vercel.app/) passed a signed-out HTTPS smoke test and Chrome two-hand integration with synthetic input. The worker and WASM returned the intended types with immutable caching. The model revalidates. All three used Brotli. The social image returned 200 and a missing asset returned 404. The owner approved the Hobby deployment. The [release workflow](https://github.com/lakshya-02/AR-PUPPET/actions) is the source of truth for hosted test status.

The first hosted run missed a preview strum on a slow renderer. Preview controls now sample gesture deltas on timestamped input events independently of draw speed. Camera gestures already run per detection. The browser check uses a single quick drag to model a flick.

## Tools used

Ponytail guided scope. Modern Web Guidance, Unslop, frontend-app-builder, frontend-testing-debugging, Playwright, accessibility-engineering, performance-optimization, propose-security-hardening and ci-cd-and-automation informed the work. The available Optimize Web workflow targets Unity, so the browser performance work used Performance Optimization, the production preview, Playwright and direct timing instrumentation. No Unity or headset target.
