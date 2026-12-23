import { readFileSync } from 'node:fs'
const rules = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')).headers
const policy = rules[0].headers
const permissions = (studio) => rules[studio ? 2 : 1].headers[0].value
function applyPermissions(server) {
  server.middlewares.use((req, res, next) => {
    const path = new URL(req.url, 'http://localhost').pathname
    res.setHeader('Permissions-Policy', permissions(path === '/studio.html'))
    next()
  })
}
const origin =
  process.env.PUBLIC_ORIGIN ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL
    : '')
if (origin && (!origin.startsWith('https://') || new URL(origin).origin !== origin))
  throw Error('PUBLIC_ORIGIN must be an HTTPS origin without a path or trailing slash')
export default {
  appType: 'mpa',
  worker: { format: 'es' },
  build: { rolldownOptions: { input: ['index.html', 'studio.html'] } },
  server: { headers: { 'Content-Security-Policy': "connect-src 'self' data: blob:" } },
  preview: { headers: Object.fromEntries(policy.map(({ key, value }) => [key, value])) },
  plugins: [
    {
      name: 'public-metadata',
      configureServer: applyPermissions,
      configurePreviewServer: applyPermissions,
      transformIndexHtml(html, ctx) {
        if (!origin || ctx.path !== '/index.html') return html
        return html
          .replace('content="/social.jpg"', 'content="' + origin + '/social.jpg"')
          .replace(
            '</head>',
            '<link rel="canonical" href="' +
              origin +
              '/"><meta property="og:url" content="' +
              origin +
              '/"></head>',
          )
      },
    },
  ],
}
