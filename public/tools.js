document.addEventListener('submit', async event => {
  const form = event.target
  const message = document.querySelector('#message')
  form.after(message)
  event.preventDefault()
  const fields = Object.fromEntries(new FormData(form))
  const password = 'next' in fields
  if (password && fields.next !== fields.repeat) {
    message.textContent = 'The new passwords do not match.'
    return
  }
  const body = password ? {current:fields.current,next:fields.next} : {...fields,version:Number(fields.version)}
  const button = form.querySelector('button')
  button.disabled = true
  message.textContent = ''
  try {
    const res = await fetch(form.action, {
      method:'POST',
      headers:{'Content-Type':'application/json','X-Callweek-Actor':document.body.dataset.actor},
      body:JSON.stringify(body), signal:AbortSignal.timeout(15000)
    })
    const result = await res.json()
    if (res.ok) location.replace(password ? '/' : '/review')
    else message.textContent = result.error || 'Please reload the page and try again.'
  } catch {
    message.textContent = 'Could not verify the result. Check your connection and reload.'
  } finally {
    button.disabled = false
  }
})
