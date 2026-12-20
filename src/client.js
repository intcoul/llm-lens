;(() => {
  const root = document.getElementById('lens-copy-location')
  const reserveErrorButton = () => root.classList.add('has-error')
  window.addEventListener('error', reserveErrorButton)
  window.addEventListener('unhandledrejection', reserveErrorButton)

  const announcement = root.querySelector('.announcement')
  const check = root.querySelector('.check-template').content.firstElementChild
  let latest = 0
  let feedback
  let timer
  let activePath

  function clearFeedback() {
    clearTimeout(timer)
    if (!feedback) return
    feedback.querySelector('.copy-check')?.remove()
    feedback.classList.remove('copied')
    announcement.textContent = ''
    feedback = null
  }

  function hidePath() {
    if (!activePath) return
    const { field, fallback } = activePath
    activePath = null
    // Removing a focused input can synchronously trigger blur.
    field.removeEventListener('blur', hidePath)
    fallback.remove()
  }

  function showPath(button, path) {
    const fallback = document.createElement('label')
    fallback.className = 'copy-path'
    const field = document.createElement('input')
    field.readOnly = true
    field.value = path
    field.setAttribute('aria-label', 'Скопировать путь вручную')
    fallback.append('⌘C', field)
    button.closest('.line,.heading').after(fallback)
    activePath = { field, fallback }
    field.addEventListener('blur', hidePath)
    field.focus({ preventScroll: true })
    field.select()
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') button.focus({ preventScroll: true })
    })
  }

  async function copyPath(button) {
    const id = ++latest
    const digits = button.querySelector('.digits')
    const path = root.dataset.path + (digits ? ':' + digits.textContent : '')
    clearFeedback()
    hidePath()
    try {
      await navigator.clipboard.writeText(path)
    } catch {
      if (id !== latest) return
      showPath(button, path)
      let copied = false
      try {
        copied = document.execCommand('copy')
      } catch {}
      if (!copied || id !== latest) return
      hidePath()
      button.focus({ preventScroll: true })
    }
    if (id !== latest) return
    feedback = button
    button.classList.add('copied', 'dimmed')
    announcement.textContent = 'Скопировано ' + path
    const target = digits ? button : button.querySelector('.symbol')
    target.prepend(check.cloneNode(true))
    timer = setTimeout(clearFeedback, 1200)
  }

  function resetHighlight(event) {
    event.currentTarget.classList.remove('dimmed')
  }

  function handleCopy(event) {
    // Copying a line number must not toggle the enclosing note.
    event.preventDefault()
    event.stopPropagation()
    copyPath(event.currentTarget)
  }

  for (const button of root.querySelectorAll('.ln, .filename')) {
    button.addEventListener('pointerenter', resetHighlight)
    button.addEventListener('focus', resetHighlight)
    button.addEventListener('click', handleCopy)
  }

  // Single clicks and keyboard activation use the browser's native disclosure.
  for (const summary of root.querySelectorAll('.edit > summary')) {
    const section = summary.parentElement
    let beforeClick
    summary.addEventListener('click', (event) => {
      if (event.detail === 0) return
      if (event.detail === 1) beforeClick = section.open
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || !selection.containsNode(summary, true)) return
      event.preventDefault()
      // The first click of a word selection may already have toggled the note.
      if (event.detail > 1 && beforeClick !== undefined) section.open = beforeClick
    })
  }

  const sections = Array.from(root.querySelectorAll('details'))
  const noteButton = root.querySelector('.file-note')
  const note = root.querySelector('.general')

  function setNote(open) {
    note.hidden = !open
    noteButton.setAttribute('aria-expanded', String(open))
  }

  const snapshot = () => [
    ...sections.filter((item) => item.open).map((item) => item.id),
    ...(note.hidden ? [] : [note.id]),
  ]
  let previous

  function restore(state) {
    const ids = state?.privateContent?.expanded
    const expanded = new Set(Array.isArray(ids) ? ids : [])
    setNote(expanded.has(note.id))
    for (const item of sections) {
      const open = expanded.has(item.id)
      if (item.open !== open) item.open = open
    }
    previous = snapshot()
  }

  function remember() {
    const expanded = snapshot()
    if (expanded.join() === previous.join()) return
    previous = expanded
    window.openai?.setWidgetState?.({ modelContent: null, privateContent: { expanded } })?.catch(() => {})
  }

  restore(window.openai?.widgetState)
  window.addEventListener('openai:set_globals', (event) => {
    const globals = event.detail?.globals
    if (globals && 'widgetState' in globals) restore(globals.widgetState)
  })
  root.addEventListener('toggle', remember, true)
  noteButton.addEventListener('click', () => {
    setNote(note.hidden)
    remember()
  })
})()
