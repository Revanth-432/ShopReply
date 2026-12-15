const form = document.querySelector('#widget-form')
const input = document.querySelector('#widget-ids')
const container = document.querySelector('#widget-previews')
const error = document.querySelector('#widget-error')
const widgetIdPattern = /^[a-f0-9]{32}$/i
const widgetOrigin = 'http://127.0.0.1:5173'

function renderWidgets(widgetIds) {
  container.replaceChildren()
  error.hidden = true
  error.textContent = ''
  if (!widgetIds.length) return

  for (const [index, widgetId] of widgetIds.entries()) {
    const card = document.createElement('article')
    card.className = 'widget-preview-card'
    const heading = document.createElement('h3')
    heading.textContent = `Shop assistant ${index + 1}`
    const frame = document.createElement('iframe')
    frame.src = new URL(`/embed/${widgetId}`, widgetOrigin).href
    frame.title = `ShopReply chat preview ${index + 1}`
    frame.width = '360'
    frame.height = '560'
    frame.loading = 'lazy'
    frame.referrerPolicy = 'no-referrer'
    card.append(heading, frame)
    container.append(card)
  }
}

function currentWidgetIds() {
  const params = new URLSearchParams(window.location.search)
  return (params.get('widgets') || params.get('widget') || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
}

const initialIds = currentWidgetIds()
if (initialIds.length) input.value = initialIds.join(', ')
renderWidgets(initialIds.filter((id) => widgetIdPattern.test(id)).slice(0, 2))

form.addEventListener('submit', (event) => {
  event.preventDefault()
  const ids = input.value.split(',').map((id) => id.trim()).filter(Boolean)
  if (!ids.length || ids.length > 2 || ids.some((id) => !widgetIdPattern.test(id))) {
    error.textContent = 'Enter one or two valid widget IDs (32 letters or numbers).'
    error.hidden = false
    return
  }
  const params = new URLSearchParams(window.location.search)
  params.set('widgets', ids.join(','))
  window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`)
  renderWidgets(ids)
})
