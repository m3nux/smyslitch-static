/* Общая интеграция согласия и счётчика для статики и SPA. */
;(function () {
  'use strict'
  var consent = window.SmyslitchConsent
  var counter = window.SmyslitchCounter
  var id = window.SmyslitchAnalyticsId
  if (!consent || !counter) return

  var paths = [
    '/',
    '/welcome',
    '/sanity',
    '/psy',
    '/taro',
    '/esoterica',
    '/query',
    '/clarify',
    '/spread-choice',
    '/shuffle',
    '/spread',
    '/reading',
    '/history',
    '/balance',
  ]
  var previous = ''
  var started = false
  var initialReferrer = document.referrer

  function safeLocation() {
    return (
      !window.location.search &&
      !window.location.hash &&
      paths.indexOf(window.location.pathname) !== -1
    )
  }

  function update() {
    if (consent.get() !== 'granted') return
    if (!safeLocation()) {
      if (started) counter.stop()
      return
    }
    if (!counter.start(id)) return
    started = true
    var current = window.location.pathname
    if (previous !== current) {
      counter.hit(current, previous || initialReferrer)
      previous = current
    }
  }

  consent.subscribe(function (state) {
    if (state === 'granted') update()
    else if (started) counter.stop()
  })
  ;['pushState', 'replaceState'].forEach(function (name) {
    var original = window.history[name]
    window.history[name] = function () {
      var result = original.apply(this, arguments)
      update()
      return result
    }
  })
  window.addEventListener('popstate', update)
  window.addEventListener('hashchange', update)
  document.addEventListener('click', function (event) {
    var target = event.target
    if (!target || !target.closest || consent.get() !== 'granted' || !safeLocation()) return
    var link = target.closest('a.head-link, a.button')
    if (
      !link ||
      ['/sanity', '/psy', '/taro', '/esoterica'].indexOf(window.location.pathname) === -1
    )
      return
    try {
      var url = new URL(link.href, window.location.href)
      if (url.origin === window.location.origin && url.pathname === '/welcome')
        counter.goal('landing_cta')
    } catch (e) {
      // Невалидный адрес не является целью.
    }
  })
  update()
})()
