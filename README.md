# Puppet Studio

A browser-based AR marionette studio. Move a 3D puppet with your hand, animate it from saved poses, or record a clean take locally. You can try it without a camera using draggable controls.

[Open Puppet Studio](https://ar-puppet.vercel.app/) · [Launch the studio](https://ar-puppet.vercel.app/studio.html) · [Watch the concept demo](https://ar-puppet.vercel.app/#demo)

![Puppet Studio landing page](docs/screens/landing-dark.jpg)

## Concept demo

https://github.com/user-attachments/assets/6a012635-ab1e-42f8-832c-1473c5eac648

The concept video contains generated imagery. Try the live studio to see the actual interface and tracking.

## What you can do

- Control six original 3D characters using one or two hands, with spring-driven motion and inverse kinematics.
- Use Solo, Music, Duo or Circus mode with stage lighting, gestures and synthesized guitar.
- Capture and edit pose keyframes, export sequences as JSON, and record videos without the editor controls. Camera frames are processed locally. Optional English voice cues require an explicit click and on-device speech recognition; microphone audio is not recorded.

## Run locally

Use Node.js 22.12+ and a WebGL 2 browser.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite, normally http://localhost:5173/. On another device, camera access needs HTTPS.

## Repository map

| Path                        | What it contains                                         |
| --------------------------- | -------------------------------------------------------- |
| `index.html`, `studio.html` | Landing page and interactive studio                      |
| `src/`                      | Tracking, physics, 3D rendering, animation and recording |
| `public/`                   | Demo media, character artwork, model and notices         |
| `test/`, `checks/`          | Automated tests and browser checks                       |
| `docs/`                     | User guide, architecture, deployment and screenshots     |

## Documentation

[User guide](docs/USER_GUIDE.md) · [Documentation index](docs/README.md) · [Architecture](docs/ARCHITECTURE.md) · [Security and privacy](SECURITY.md) · [Deployment](docs/DEPLOYMENT.md)

## License

Puppet Studio’s original source code is available under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use requires separate permission. The license does not cover the generated demo, model weights, trademarks or third-party assets. See [credits and third-party notices](docs/USER_GUIDE.md#rights-and-assets).

## Contact

[Lakshya Singh — Portfolio](https://www.lakshya02.in/)
