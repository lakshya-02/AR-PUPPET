# Puppet Studio handover

[Public site](https://ar-puppet.vercel.app/) · [Studio](https://ar-puppet.vercel.app/studio.html) · [Public source](https://github.com/lakshya-02/AR-PUPPET) · [Checks](https://github.com/lakshya-02/AR-PUPPET/actions)

## System

```text
GitHub main → Actions checks
Reviewed checkout → manual Vercel CLI deploy → HTTPS static CDN
                                              ↓
Browser → poster (index.html) → studio.html + src/main.js
    Camera → video + capture → MediaPipe worker / WASM
               ↓                     ↓
           background          palm and gesture tracking → Web Audio
               ↓                     ↓
           live stage ← Three.js + SVG ← 120 Hz springs and constrained IK
```

HTML, CSS, vanilla JavaScript modules, Vite 8, Three.js 0.188, MediaPipe Tasks Vision 1.5, Web Workers, WebAssembly and Web Audio. The source lives in src, public and the two HTML entries. Node and npm support development and builds. There is no backend process, database, account system, application API or server-side inference. This keeps interaction independent of network latency after static assets load.

Vercel serves the dist directory of project ar-puppet. Production HTTPS, worker delivery, WASM, model, security headers and signed-out access were verified. The Hobby plan costs $0 within personal noncommercial limits including 100 GB of transfer. See [provider terms](https://vercel.com/pricing) and [usage](https://vercel.com/docs/pricing). No paid add-ons. The public GitHub repository uses main. Actions runs checks automatically. Git pushes alone do not deploy.

## Operation

Start camera requires permission. Once multiple lenses are available, the icon beside Expand switches during a performance. The active worker and tracks stop first. A known device ID, facing constraints and an alternate ID cover different browsers. Failure attempts to restore the prior lens. Open the hand again because camera geometry changed. Front starts mirrored, rear unmirrored. Each mirror override lasts for the session. Mode, movement, cast, sound and physics survive switching.

Use the sun/moon toggle on either page. Only the light/dark preference persists. Advanced settings holds mirror, strings, markers, mapping, physics tuning, quality, imports and diagnostics. The mobile Controls button collapses the panel. Solo and Duo allow the full cast. Theatre exposes stage and story controls. Music reserves A for Guitarist and can include a partner.

Pose animation captures root transforms and puppet controls as structured keyframes. Move the puppet between captures, scrub or play the eased sequence, then save/load JSON locally. This is screen-space pose animation; grounded locomotion is not implemented. A user-started stage recording composites the camera and puppet locally and is offered as a video download; it excludes editing overlays, never requests microphone access, and is not uploaded. Camera frames and raw hand landmarks stay in the browser. Stop or hide the page to release camera capture and audio. Same-origin CSP, framing protection, HSTS, permissions policy and bounded embedded imports are described in [SECURITY.md](SECURITY.md). Never commit local CLI tokens or camera fixtures.

## Commands

Use Node 24 and npm, with Chrome installed. Run npm ci then npm run dev. For a production rehearsal use npm run build then npm run preview.

```sh
npm ci
npx playwright install firefox webkit
npm run check
npm run test:browser
npm run test:layout
node checks/switch.js
git push origin main
npx --yes vercel@69.6.1 deploy --prod --scope lakshya-02s-projects
node checks/https.js https://ar-puppet.vercel.app
```

Deploy only from an authorized reviewed checkout linked to the existing project. If needed, run `npx --yes vercel@69.6.1 link --project ar-puppet --scope lakshya-02s-projects`. See [deployment instructions](DEPLOYMENT.md) for previews and rollback.

## Remaining validation

The switching test simulates two device IDs with browser video tracks. Set PUPPET_CAMERA to a two-hand Y4M fixture to check landmark reflection. STUDIO_ORIGIN can point to the deployed origin with trailing slash. No physical phone validation is implied. Confirm Android Chrome and iPhone Safari lens choice, rotation, occlusion, identity through crossings, thermal performance and guitar latency using [this checklist](docs/DEVICES.md). Browsers that hide device identities can limit switching. Only the static resources need internet access.
