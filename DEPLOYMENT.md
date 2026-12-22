# Deployment

## Status and choice

[The public candidate](https://ar-puppet.vercel.app/) runs on the Vercel Hobby plan. The CLI deploys independently of GitHub Actions. Complete the [device checks](docs/DEVICES.md) before general release.

Vercel fits the existing Vite build, offers automatic HTTPS, [header rules](https://vercel.com/docs/project-configuration/vercel-json), [CDN compression](https://vercel.com/docs/how-vercel-cdn-works/compression), previews and rollback. No functions or storage required. [Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/) also fits its 25 MiB individual file limit, but would need [a separate header file](https://developers.cloudflare.com/pages/configuration/headers/). [Netlify](https://www.netlify.com/pricing/) is another static option with credit-based metering. Keeping one deployment target avoids maintaining multiple policies.

Budget **$0/month** for a personal, non-commercial deployment within [Hobby terms](https://vercel.com/pricing) and the [100 GB included transfer](https://vercel.com/docs/pricing). No paid services or domain assumed. A cold camera visit can request a 7.82 MB model and 13.79 MB WASM before compression. Allowing 23 MB per cold start gives roughly 4,300 visits per 100 GB, ignoring other traffic and quotas. Actual compression, caching and provider limits change the figure. Check eligibility and usage before publishing, especially for commercial use.

## Build and check

Use Node 24, npm and Chrome. In PowerShell use npm.cmd and npx.cmd if scripts are restricted.

```sh
npm ci
npx playwright install firefox webkit
npm run check
npm audit --audit-level=high
npm run test:browser
npm run test:layout
```

Review the Gitleaks result in CI or run `gitleaks git --redact .` locally after committing. The workflow does not need hosting credentials. It verifies code on push and pull request. Set it as a required check for the protected main branch before connecting automatic production deployment.

## Publish after approval

From the repository root, use the following [Vercel CLI](https://vercel.com/docs/cli/deploy) commands.

```sh
npx --yes vercel@69.6.1 login
npx --yes vercel@69.6.1 link
npx --yes vercel@69.6.1 deploy
```

Skip login when already signed in. Choose the intended personal scope and link the existing project named ar-puppet, using the current directory and Vite. Keep Node 24, npm ci, npm run build and dist. Use the preview URL printed by deploy. With protected previews, sign in to view them. Leave preview access restrictions intact. Check the stage, controls, camera and console. Disable optional toolbar or analytics injection at the host if it violates CSP.

No secrets or environment file required. The build uses [VERCEL_PROJECT_PRODUCTION_URL](https://vercel.com/docs/environment-variables/system-environment-variables) for canonical and social links. For a custom host set PUBLIC_ORIGIN to the exact HTTPS origin without a path or trailing slash and rebuild. Invalid values stop the build. When neither is known the build omits canonical and uses a relative preview image.

After preview approval, from the same reviewed revision run

```sh
npx --yes vercel@69.6.1 deploy --prod
```

For public GitHub delivery, first review `git remote -v` and `git status`, then publish with `git push -u origin main` only when authorized. Optionally connect that repo in Vercel Git settings with main as production. Use preview branches for subsequent changes. Never force-push over remote work.

## Validate and recover

Use the production origin printed by the CLI for the following PowerShell check. The script uses a fake Chrome video device. It expects an anonymously accessible URL without an authentication redirect.

```powershell
$origin = Read-Host 'Production HTTPS origin'
node checks/https.js $origin
```

- Confirm 200 for / and /studio.html and 404 for missing assets. Both entries are static documents. Do not configure a catch-all rewrite.
- Verify HTTPS and security headers on the documents and worker. Inspect the Network panel for JS, application/wasm and application/octet-stream model types, compression where supported, one-year immutable caching only on hashed assets, and revalidation of the unversioned model. Check social metadata and the icon. These GETs replace an API health endpoint.
- Complete real camera checks over HTTPS. A local preview cannot establish hosted behavior.
- If a regression appears, select the previous working deployment in Vercel and use [Instant Rollback](https://vercel.com/docs/instant-rollback) or run `npx --yes vercel@69.6.1 rollback` and confirm the target. Repeat the smoke test. Revert the offending change in Git, review and deploy again. On a first deploy with no earlier version, restrict public access until fixed.
