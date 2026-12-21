/**
 * Баннер согласия на аналитику — один файл для статических страниц
 * (`docs/marketing/smyslitch-landing/*`, `public/` отдаётся как есть) и для SPA:
 * подключается обычным `<script src="/analytics-consent.js">`, без сборки,
 * без импортов и без внешних запросов (ни шрифтов, ни картинок, ни SDK).
 *
 * Контракт (ТЗ по согласию, 16.12):
 *   • никакого автоматического согласия — состояние `null`, пока пользователь
 *     сам не нажал кнопку; значение пишется в localStorage только из клика;
 *   • сбой хранилища (приватный режим Safari, отключённые данные сайта,
 *     переполненная квота) = решение НЕ считается принятым: `get()` остаётся
 *     `null`, подписчику уходит `null` — аналитика не инициализируется
 *     (fail-closed, «отказ оставляет сервис полностью работоспособным»);
 *   • неудачная запись не оставляет прежнего флага: если человек нажал
 *     «Отказаться», а `setItem` упал, старый `granted` стирается, а когда
 *     стереть не удалось — значение помечается неавторитетным и `get()`
 *     больше его не отдаёт (до первой удачной записи или до события из
 *     другой вкладки, доказывающего, что хранилище живо);
 *   • отзыв согласия в другой вкладке того же origin (`storage`) доходит до
 *     подписчиков здесь: счётчик останавливается, баннер показывается заново;
 *   • ссылка на `/privacy` и две кнопки; доступность — `role="region"` +
 *     `aria-label`/`aria-describedby`, настоящие `<button>`, различимые имена,
 *     фокус только по явному вызову `show()` (автопоказ при загрузке фокус не
 *     крадёт);
 *   • конкретный счётчик сюда не привязан: модуль — единственный источник
 *     ответа на вопрос «можно ли вообще подгружать аналитику».
 *
 * API: `window.SmyslitchConsent` = { STORAGE_KEY, get, subscribe, show, hide,
 * storageAvailable }.
 */
;(function () {
  'use strict'

  var STORAGE_KEY = 'smyslich.analytics.consent'
  var GRANTED = 'granted'
  var DENIED = 'denied'
  var ROOT_ID = 'smyslitch-analytics-consent'
  var STYLE_ID = 'smyslitch-analytics-consent-style'

  var TEXT = {
    label: 'Согласие на аналитику',
    body:
      'Мы собираем обезличенную статистику посещений, чтобы видеть, что в сервисе работает, а что нет. ' +
      'Тексты ваших запросов и разборов туда не попадают, а технические файлы для входа работают всегда.',
    policy: 'политика конфиденциальности',
    allow: 'Разрешить',
    deny: 'Отказаться',
  }

  var listeners = []
  // false после первого сбоя хранилища; читается интегратором через
  // storageAvailable(), чтобы не пытаться инициализировать счётчик вслепую.
  var usable = true
  // true, если значение в хранилище НЕ авторитетно: неудачная запись
  // (квота, read-only ФС) оставляет прежний `granted`, а человек нажал
  // «Отказаться» → старый флаг не имеет права пережить этот клик.
  var untrusted = false
  // Последнее состояние, о котором знают подписчики: нужно, чтобы событие
  // `storage` из другой вкладки не дёргало колбэки на том же значении.
  var known = null

  /**
   * Прочитать записанное решение; любое чужое значение = «не решено».
   *
   * Чтение — единственное место, где состояние сходится с хранилищем, поэтому
   * расхождение с тем, что уже знают подписчики, сообщается сразу: иначе
   * счётчик продолжит работать по «granted», которого больше нет (сбой чтения,
   * отзыв в другой вкладке, протухший флаг после неудачной записи).
   * Рекурсии нет: `notify` выставляет `known` ДО вызова колбэков.
   */
  function readStored() {
    var state = null
    if (!untrusted) {
      try {
        var raw = window.localStorage.getItem(STORAGE_KEY)
        state = raw === GRANTED || raw === DENIED ? raw : null
      } catch (err) {
        usable = false
        state = null
      }
    }
    if (state !== known) notify(state)
    else known = state
    return state
  }

  /**
   * Лучшая попытка стереть неавторитетное значение. Стерлось — состояние
   * честно «не решено» и недоверие снимаем; не стерлось — держим
   * `untrusted`, чтобы `get()` не отдал старый флаг.
   */
  function purge() {
    try {
      window.localStorage.removeItem(STORAGE_KEY)
      untrusted = false
      return true
    } catch (err) {
      usable = false
      return false
    }
  }

  /** @returns {boolean} удалось ли записать (иначе решения не существует). */
  function writeStored(value) {
    try {
      window.localStorage.setItem(STORAGE_KEY, value)
      untrusted = false
      return true
    } catch (err) {
      usable = false
      untrusted = true
      purge()
      return false
    }
  }

  function notify(state) {
    known = state
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](state)
      } catch (err) {
        // подписчик не должен ломать остальных и сам баннер
      }
    }
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return
    var style = document.createElement('style')
    style.id = STYLE_ID
    // Инлайновые правила, а не style.css: файл живёт и на лендингах, и в SPA,
    // где свои стили. Никаких @import и внешних шрифтов.
    style.textContent = [
      '.smyslitch-consent{position:fixed;inset-inline:0;bottom:0;z-index:2147483000;',
      'background:#fffdf8;color:#1b1a17;border-top:1px solid #d8d2c4;padding:16px;',
      'font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}',
      '.smyslitch-consent:focus{outline:2px solid #b4472e;outline-offset:-2px}',
      '.smyslitch-consent__inner{max-width:760px;margin:0 auto;display:flex;flex-wrap:wrap;',
      'gap:12px;align-items:center;justify-content:space-between}',
      '.smyslitch-consent__text{margin:0;flex:1 1 260px}',
      '.smyslitch-consent__link{color:#b4472e;text-decoration:underline}',
      '.smyslitch-consent__actions{display:flex;gap:8px;flex-wrap:wrap}',
      '.smyslitch-consent__btn{min-height:44px;padding:10px 18px;border-radius:8px;cursor:pointer;',
      'font:inherit;font-weight:600;border:1px solid #1b1a17;background:#1b1a17;color:#fffdf8}',
      '.smyslitch-consent__btn--secondary{background:transparent;color:#1b1a17}',
      '.smyslitch-consent__btn:focus-visible{outline:2px solid #b4472e;outline-offset:2px}',
      '@media (prefers-reduced-motion:reduce){.smyslitch-consent{scroll-behavior:auto}}',
    ].join('\n')
    document.head.appendChild(style)
  }

  function button(label, value, secondary) {
    var btn = document.createElement('button')
    btn.type = 'button'
    btn.className = secondary
      ? 'smyslitch-consent__btn smyslitch-consent__btn--secondary'
      : 'smyslitch-consent__btn'
    btn.setAttribute('data-consent-choice', value)
    btn.textContent = label
    btn.addEventListener('click', function () {
      choose(value)
    })
    return btn
  }

  function choose(value) {
    var stored = writeStored(value)
    hide()
    // Fail-closed: не записалось — значит согласия нет, каким бы ни был клик;
    // прежний флаг (в т.ч. `granted`) к этому моменту снят или помечен
    // неавторитетным, поэтому `get()` после отказа уже не вернёт «granted».
    notify(stored ? value : null)
  }

  /**
   * @param {boolean} [focus] сместить фокус в баннер (по умолчанию да — вызов
   *   делает человек из ссылки «Настройки cookie»; автопоказ при загрузке
   *   передаёт false, чтобы не красть фокус у клавиатурника).
   */
  function show(focus) {
    if (!document.body) return null
    injectStyles()
    var existing = document.getElementById(ROOT_ID)
    if (existing) {
      if (focus !== false) existing.focus()
      return existing
    }

    var root = document.createElement('div')
    root.id = ROOT_ID
    root.className = 'smyslitch-consent'
    root.setAttribute('role', 'region')
    root.setAttribute('aria-label', TEXT.label)
    root.setAttribute('aria-describedby', ROOT_ID + '-text')
    root.setAttribute('tabindex', '-1')

    var inner = document.createElement('div')
    inner.className = 'smyslitch-consent__inner'

    var text = document.createElement('p')
    text.className = 'smyslitch-consent__text'
    text.id = ROOT_ID + '-text'
    text.appendChild(document.createTextNode(TEXT.body + ' Подробно — в '))
    var link = document.createElement('a')
    link.className = 'smyslitch-consent__link'
    link.href = '/privacy'
    link.textContent = TEXT.policy
    text.appendChild(link)
    text.appendChild(document.createTextNode('.'))

    var actions = document.createElement('div')
    actions.className = 'smyslitch-consent__actions'
    actions.appendChild(button(TEXT.allow, GRANTED, false))
    actions.appendChild(button(TEXT.deny, DENIED, true))

    inner.appendChild(text)
    inner.appendChild(actions)
    root.appendChild(inner)
    document.body.appendChild(root)

    if (focus !== false) root.focus()
    return root
  }

  function hide() {
    var existing = document.getElementById(ROOT_ID)
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing)
  }

  /**
   * Согласие изменено ДРУГИМ документом того же origin (вкладка/окно): событие
   * `storage` приходит только сюда, в источник изменения оно не дублируется,
   * так что собственный клик пользователя на него не влияет.
   *
   * Здесь важно ровно обратное направление: отзыв в другой вкладке обязан
   * остановить подписчиков и здесь (иначе страница, уже поднявшая счётчик,
   * продолжит слать данные после «Отказаться»). Событие заодно доказывает, что
   * хранилище живо, — недоверие после неудачной записи снимается.
   */
  function onExternalChange(event) {
    // key === null — очистка всего хранилища (наш ключ тоже снят).
    if (event && event.key !== undefined && event.key !== null && event.key !== STORAGE_KEY) {
      return
    }
    untrusted = false
    usable = true
    readStored()
    // Решение снято — переспрашиваем; решение появилось — баннер не нужен.
    if (known === null) show(false)
    else hide()
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    /** 'granted' | 'denied' | null — null и при сбое хранилища. */
    get: readStored,
    /**
     * Подписка на решение. Вызывается при каждом выборе; если решение уже
     * записано (интегратор подключился позже), callback получает его сразу —
     * иначе согласие пользователя осталось бы нечитаемым.
     * @returns {Function} отписка
     */
    subscribe: function (fn) {
      if (typeof fn !== 'function') return function () {}
      // Читаем ДО регистрации: иначе readStored уведомил бы уже и этого
      // подписчика, и явный вызов ниже дал бы дубль.
      var current = readStored()
      listeners.push(fn)
      if (current !== null) fn(current)
      return function unsubscribe() {
        var at = listeners.indexOf(fn)
        if (at >= 0) listeners.splice(at, 1)
      }
    },
    show: show,
    hide: hide,
    /** false, если хранилище недоступно → аналитику не инициализировать. */
    storageAvailable: function () {
      readStored()
      return usable
    },
  }

  // Повторное подключение скрипта (или перезагрузка модуля в тесте): снимаем
  // слушатель прежней копии ДО публикации новой, чтобы событие `storage` не
  // обрабатывали две версии модуля с разным внутренним состоянием.
  var previous = window.SmyslitchConsent
  if (previous && previous.__handler) {
    window.removeEventListener('storage', previous.__handler)
  }
  // Служебное поле: нужно, чтобы следующая копия сняла именно этот слушатель.
  api.__handler = onExternalChange

  window.SmyslitchConsent = api

  if (window.addEventListener) {
    window.addEventListener('storage', onExternalChange)
  }

  function start() {
    // Показываем только пока решения нет; уже выбравшего не дерём вторично.
    if (readStored() === null) show(false)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start)
  } else {
    start()
  }
})()
