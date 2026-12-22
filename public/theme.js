const root = document.documentElement
root.dataset.theme = 'light'
try {
  if (localStorage.getItem('theme') === 'dark') root.dataset.theme = 'dark'
} catch {}
document.addEventListener('DOMContentLoaded', () => {
  const button = document.getElementById('theme')
  if (!button) return
  const sync = () => button.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'))
  sync()
  button.onclick = () => {
    const change = () => {
      const theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
      root.dataset.theme = theme
      try {
        localStorage.setItem('theme', theme)
      } catch {}
      sync()
    }
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const rect = button.getBoundingClientRect()
      root.style.setProperty(
        '--reveal',
        rect.left + rect.width / 2 + 'px ' + (rect.top + rect.height / 2) + 'px',
      )
      document.startViewTransition(change)
    } else change()
  }
})
