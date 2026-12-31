const toggle = document.querySelector('.theme')
toggle.addEventListener('click', () => {
  const dark = document.documentElement.classList.toggle('dark')
  toggle.setAttribute('aria-pressed', String(dark))
})
