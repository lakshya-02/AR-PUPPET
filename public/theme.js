const root = document.documentElement
try {
  const choice = localStorage.getItem('theme')
  if (choice === 'light' || choice === 'dark') root.dataset.theme = choice
} catch {}
document.addEventListener('DOMContentLoaded', () => {
  const picker = document.getElementById('theme')
  if (!(picker instanceof HTMLSelectElement)) return
  picker.value = root.dataset.theme || 'system'
  picker.onchange = () => {
    if (picker.value === 'system') delete root.dataset.theme
    else root.dataset.theme = picker.value
    try {
      if (root.dataset.theme) localStorage.setItem('theme', picker.value)
      else localStorage.removeItem('theme')
    } catch {}
  }
})
