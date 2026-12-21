/**
 * Счётчик визитов (Яндекс Метрика) — второй слой аналитики, изолированный
 * файл. ТЗ — спецификация второго слоя аналитики v1 от 16.12 в docs/marketing/
 * (границы — §2, §3; секреты — §5); номер §, а не имя файла: guard сборки
 * (scripts/check-analytics-domains.mjs) читает public/ как текст и отклоняет
 * латинические названия чужих SDK вне единственной разрешённой строки —
 * канонического URL загрузчика ниже. Регистр и написание той строки — точные.
 *
 * Подключается обычным `<script src="/analytics-counter.js">` (лендинги из
 * docs/marketing/smyslitch-landing и SPA из public/ — один и тот же файл), без
 * сборки, без импортов и без чтения чужих модулей. Сам файл при загрузке НЕ
 * делает ничего: ни запросов, ни таймеров, ни инициализации, ни авто-хита —
 * только вешает `window.SmyslitchCounter` (интегратор вызывает
 * `window.SmyslitchCounter.start`, других имён у модуля нет).
 *
 * Контракт вызывающего кода (запуск — ответственность интегратора):
 *   start(id)            включить счётчик; вызывать ТОЛЬКО после согласия
 *                        (window.SmyslitchConsent.get() === 'granted' и
 *                        storageAvailable()), id — номер счётчика из
 *                        переменной окружения сборки, в репозиторий не
 *                        коммитится (ТЗ §5);
 *   hit(path, referrer)  визит по строгому белому списку путей;
 *   goal(name)           единственная цель landing_cta, без параметров;
 *   stop()               выключить счётчик и запретить новые хиты.
 *
 * Формы команд взяты из табели команд самого SDK (block `xe`/`we` в tag.js:
 * hit → "h", reachGoal → "g", destruct → "d", плюс init), а не на память:
 *   ym(id, "hit", <url>, { referer: <адрес> }) — третьим аргументом строка
 *     URL, объектом четвёртым — referer (валидируется как referrer||referer);
 *     объект третьим аргументом SDK читает как URL и ломает хит;
 *   ym(id, "reachGoal", <имя цели>) — команды goal (без reach) в SDK нет;
 *   ym(id, "destruct") — снятие счётчика.
 *
 * Почему интерфейс такой узкий:
 *  • в счётчик не должны попадать тексты запросов/разборов и адреса почты
 *    (ТЗ §2.1, §3 «чего заводить нельзя»). Поэтому сюда физически нельзя
 *    передать `params`, заголовок страницы, произвольный URL или произвольное
 *    имя цели: всё, что уходит в очередь, — значения из конечных белых
 *    списков и origin внешнего реферера. Имена целей с `/ & = ? #` SDK
 *    отбрасывает сам, но полагаться на это нельзя — список держим здесь.
 *  • Некорректный id (не «положительные цифры») = отказ без побочных
 *    эффектов: загрузчик не вставляется, очередь `ym` не создаётся.
 *  • Грязный адрес = отказ тоже без побочных эффектов (защита в самом модуле,
 *    а не в вызывающем коде): если у страницы есть query или hash, либо её
 *    путь вне белого списка (/auth/…, /spread/<id>, 404, /settings), start()
 *    возвращает false и не трогает сеть. Инициализация поднимает SDK-запросы,
 *    которые читают адрес страницы сами — токен ушёл бы независимо от
 *    наших аргументов, поэтому такие адреса не инициализируем вовсе. Отказ не
 *    лочит модуль: когда приложение снимет query (history.replaceState),
 *    start() можно вызвать снова.
 *  • Сбой загрузки SDK не вечен: тег с ошибкой убирается, следующая команда
 *    (hit/goal) повторяет попытку, но всего не больше MAX_TAG_ATTEMPTS раз; а
 *    непрочитанная очередь наша и не растёт бесконечно — сверху держим init,
 *    из-под потолка уходят самые старые хиты/цели (офлайн-сессия).
 *  • Реферер — либо свой путь из списка, либо origin внешнего домена;
 *    путь/запрос/якорь/userinfo внешнего адреса отбрасываются, чтобы в
 *    счётчик не попало то, что было в URL.
 *  • `referrerpolicy="no-referrer"` на теге загрузчика — адрес страницы не
 *    утекает в запрос к чужому хосту вместе с самим SDK.
 *
 * Гонка согласия (решение 16.12 — одно решение на заход страницы):
 *  • stop() деактивирует счётчик НАВСЕГДА для этой страницы: новые хиты и цели
 *    запрещены, повторный stop — no-op, а start() после stop отказывает
 *    (возврат согласия = новый визит, то есть перезагрузка страницы);
 *  • если tag.js ещё не отработал onload, stop() аннулирует незаписанные команды
 *    своей очереди и убирает тег — при отозванном согласии счётчик не
 *    поднимается вообще, даже если ответ уже в пути; но так как скрипт мог
 *    выполниться раньше обработчика load, в очереди остаётся и destruct;
 *  • после onload (или если загрузчик привёл интегратор) уходит официальный
 *    destruct; признаков загрузки по идентичности window.ym нет — tag.js её не
 *    подменяет, поэтому единственный наблюдаемый флаг — onload тега, и после
 *    него очередь SDK больше не урезается.
 * Перезагрузку модуль не делает и не заставляет.
 *
 * Регресс — src/marketing/analyticsCounter.test.ts (id, init, whitelist
 * путей и реферера, имя цели, stop и гонка загрузки, отсутствие сети).
 */
;(function () {
  'use strict'

  /** Ровно официальный загрузчик (ТЗ §2.2); иная строка — блок guard'а сборки. */
  var TAG_URL = 'https://mc.yandex.ru/metrika/tag.js'

  /** Белый список путей (контракт 16.12): точное совпадение, всё остальное — молчание. */
  var ALLOWED_PATHS = [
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

  /** Единственная цель: клик по CTA лендинга (ТЗ §3). */
  var ALLOWED_GOAL = 'landing_cta'

  var MAX_ID_DIGITS = 15
  // D5: попыток загрузить загрузчик — три (старт + два повтора). Один сбой сети
  // (офлайн-старт, слабая мобильная, адблок) не должен убивать счётчик на всю
  // страницу, но и долбить чужой хост бесконечно мы не права не имеем.
  var MAX_TAG_ATTEMPTS = 3
  // D5: потолок непрочитанной очереди — офлайн-сессия не копит маршруты вечно.
  var MAX_PENDING = 50
  var scriptInjected = false
  var started = false
  var stopped = false
  var sdkLoaded = false
  var tagAttempts = 0
  var counterId = 0
  // Стенд очереди, который создали мы (нужен, чтобы не трогать чужую). При этом
  // идентичность window.ym НЕ является признаком загрузки: реальный tag.js её не
  // подменяет — он дочитывает и привязывает нашу очередь, а функция остаётся
  // той же. Единственный наблюдаемый нами факт загрузки — onload тега.
  var ymStub = null
  var tagEl = null

  /** Путь принимается только целым совпадением: ни query, ни hash, ни регистра. */
  function isAllowedPath(value) {
    if (typeof value !== 'string') return false
    for (var i = 0; i < ALLOWED_PATHS.length; i++) {
      if (ALLOWED_PATHS[i] === value) return true
    }
    return false
  }

  /** Номер счётчика: положительные цифры, целый и в пределах safe integer. */
  function counterIdOf(id) {
    if (typeof id === 'number') {
      if (!isFinite(id) || Math.floor(id) !== id) return 0
      if (id < 1 || id > 9007199254740991) return 0
      return id
    }
    if (typeof id === 'string') {
      // Только цифры, без пробелов/знаков/ведущего нуля: «положительные цифры».
      if (id.length > MAX_ID_DIGITS || !/^[1-9][0-9]*$/.test(id)) return 0
      return Number(id)
    }
    return 0
  }

  /** Официальная очередь ym: tag.js дочитывает её, если SDK ещё не дошёл. */
  function ensureQueue() {
    if (typeof window.ym === 'function') return
    var queue = function () {
      queue.a.push(arguments)
    }
    queue.a = []
    queue.l = 1 * new Date()
    window.ym = queue
    ymStub = queue
  }

  /** Один вызов счётчика; список аргументов — чтобы формы команд читались явно. */
  function send(args) {
    var queue = window.ym
    if (typeof queue !== 'function') return false
    queue.apply(null, args)
    trimPending(queue)
    return true
  }

  /**
   * Непрочитанная очередь только наша: чужую (интегратора или живого SDK) не
   * трогаем. Сверху — init, его не выбрасываем, иначе счётчик не поднимется
   * никогда; из-под потолка уходят самые старые хиты/цели.
   */
  function trimPending(queue) {
    if (sdkLoaded || queue !== ymStub) return
    var list = queue.a
    if (!list || typeof list.length !== 'number' || typeof list.splice !== 'function') {
      return
    }
    while (list.length > MAX_PENDING) list.splice(1, 1)
  }

  /** Вставляет загрузчик; при ошибке сети попытку можно повторить (D5). */
  function loadTag() {
    if (scriptInjected) return
    if (tagAttempts >= MAX_TAG_ATTEMPTS) return
    var scripts = document.scripts
    for (var i = 0; i < scripts.length; i++) {
      if (scripts[i].src === TAG_URL) {
        // Чужой тег (сниппет интегратора): его onload мы наблюдать не можем,
        // поэтому считаем SDK загруженным — stop обязан послать destruct, а
        // урезать очередь интегратора мы не имеем права.
        scriptInjected = true
        sdkLoaded = true
        return
      }
    }
    var tag = document.createElement('script')
    tag.async = true
    tag.src = TAG_URL
    // Атрибут, а не свойство: рефлечится в HTML и не зависит от поддержки IDL.
    tag.setAttribute('referrerpolicy', 'no-referrer')
    tag.onload = function () {
      sdkLoaded = true
    }
    tag.onerror = function () {
      // Сбой загрузки ≠ «уже загружено»: тег убираем, флаг сбрасываем, следующий
      // hit/goal попробует ещё раз (всего MAX_TAG_ATTEMPTS попыток).
      if (tagEl !== tag) return
      scriptInjected = false
      tagEl = null
      if (tag.parentNode) tag.parentNode.removeChild(tag)
    }
    var first = document.getElementsByTagName('script')[0]
    if (first && first.parentNode) first.parentNode.insertBefore(tag, first)
    else if (document.head) document.head.appendChild(tag)
    tagEl = tag
    tagAttempts += 1
    scriptInjected = true
  }

  /**
   * Команда имеет смысл, только если загрузчик ещё может дойти до страницы:
   * живой SDK (или чужая очередь) принимает всегда; наша очередь принимает,
   * пока попытка в полёте или они ещё не исчерпаны. После последней неудачной
   * попытки — false, и очередь не растёт (мертвые маршруты в памяти не нужны).
   */
  function deliverable() {
    if (sdkLoaded) return true
    if (window.ym !== ymStub) return true
    if (scriptInjected) return true
    return tagAttempts < MAX_TAG_ATTEMPTS
  }

  /**
   * Пока SDK не перехватил нашу очередь, тег обязан быть в DOM: после сбоя
   * загрузки его там нет, и следующая команда повторяет попытку (D5).
   */
  function ensureTag() {
    if (sdkLoaded || window.ym !== ymStub) return
    loadTag()
  }

  /** Имена идентификатора посетителя: `uid` (сам id) и `d` (дата первого визита). */
  var ID_NAMES = ['uid', 'd']

  /**
   * Кандидаты домена cookie — те же формы, что пишет SDK (Jd/Kd в tag.js):
   * без домена (host-only), точный хост с точкой и регистровый домен с точкой.
   */
  function cookieDomains() {
    var out = ['']
    var host = ''
    try {
      host = window.location.hostname || ''
    } catch (err) {
      return out
    }
    if (!host) return out
    if (host.indexOf('.') === -1) {
      out.push(host)
      return out
    }
    out.push('.' + host)
    out.push('.' + host.split('.').slice(-2).join('.'))
    return out
  }

  /**
   * Удаление известных идентификаторов счётчика на устройстве при остановке.
   * Команда destruct куки НЕ
   * снимает: в tag.js нет ни одной ветки удаления `_ym_uid`/`_ym_d`, а ид
   * переживает чистку cookie, потому что дублируется в localStorage (stores
   * Ld/Me/Ne) и восстанавливается оттуда. Значим удаляем оба носителя; чужие
   * ключи (наши `smyslich.*`) не трогаем.
   * @param {number} id номер счётчика — нужны и его суффиксные ключи.
   */
  function eraseIdentifier(id) {
    var i = 0
    var j = 0
    var name = ''
    var domains = cookieDomains()
    for (; i < ID_NAMES.length; i++) {
      name = '_ym_' + ID_NAMES[i]
      for (j = 0; j < domains.length; j++) {
        try {
          document.cookie =
            name +
            '=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT' +
            (domains[j] ? '; domain=' + domains[j] : '')
        } catch (err) {
          // cookie может быть недоступен — идём дальше по списку форм
        }
      }
    }
    // Плюс два служебных следа, которые destruct не снимает: очередь повторных
    // отправок (`Me(a).B("retryReqs")` → `_ym_retryReqs`) и идентификатор сессии
    // этого счётчика (`Ne(a, id).B("lsid")` → `_ym<номер>_lsid`). Прочие ключи,
    // включая неизвестные нам `_ym*`, не трогаем: sweeping по префиксу сбивает
    // чужие данные и не обоснован контрактом.
    var keys = [
      '_ym_uid',
      '_ym_d',
      '_ym' + id + '_uid',
      '_ym' + id + '_d',
      '_ym_retryReqs',
      '_ym' + id + '_lsid',
    ]
    for (i = 0; i < keys.length; i++) {
      try {
        window.localStorage.removeItem(keys[i])
      } catch (err) {
        // приватный режим или сбой хранилища: удаляем то, что доступно
      }
    }
  }

  /**
   * Защита D2: страница с query/hash или путь вне белого списка — счётчик не
   * поднимаем вообще. Инициализация сама по себе отправляет запрос, в котором
   * SDK читает адрес страницы сам (авто-события, geobase, clickmap), поэтому
   * токен/параметр из адреса ушёл бы независимо от наших аргументов. Отказ не
   * лочит модуль: когда приложение снимет query, start() можно вызвать снова.
   */
  function startableHere() {
    var loc = window.location
    if (!loc) return false
    if (loc.search || loc.hash) return false
    return isAllowedPath(loc.pathname)
  }

  /**
   * Убирает из непрочитанной очереди всё, что относилось к нашему счётчику
   * (init и возможные хиты). Очередь — массив arguments-объектов.
   */
  function discardQueued(queue) {
    var list = queue.a
    if (!list || typeof list.length !== 'number' || typeof list.splice !== 'function') {
      return
    }
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i] && list[i][0] === counterId) list.splice(i, 1)
    }
  }

  function parseAbsolute(value) {
    try {
      return new window.URL(value)
    } catch (err) {
      return null
    }
  }

  /**
   * Реферер → безопасное значение или пустая строка («реферера нет»).
   * Свой абсолютный адрес сворачивается в путь из белого списка, чужой —
   * в origin, остальное отбрасывается.
   */
  function safeReferrer(raw) {
    if (typeof raw !== 'string' || raw.length === 0) return ''
    if (raw.charAt(0) === '/') {
      if (raw.charAt(1) === '/') return '' // протокол-относительный чужой хост
      return isAllowedPath(raw) ? raw : ''
    }
    var url = parseAbsolute(raw)
    if (!url) return ''
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    var here = window.location
    if (here && url.host === here.host) {
      return isAllowedPath(url.pathname) ? url.pathname : ''
    }
    // origin = scheme://host[:port]: пути, запроса, якоря и userinfo в нём нет.
    return url.origin && url.origin !== 'null' ? url.origin : ''
  }

  function initOptions() {
    // Только эти шесть ключей (контракт 16.12); никаких params/triggerEvent.
    return {
      defer: true,
      webvisor: false,
      clickmap: true,
      trackLinks: false,
      sendTitle: false,
      disableYtm: true,
    }
  }

  var api = {
    /**
     * @param {number|string} id номер счётчика — только положительные цифры.
     * @returns {boolean} запущен ли счётчик (false = никаких сетевых действий).
     */
    start: function (id) {
      // Решение о согласии — одно на заход страницы: после stop() счётчик на
      // этой странице больше не поднимается (возврат согласия = новый визит).
      if (stopped) return false
      var numeric = counterIdOf(id)
      if (numeric === 0) return false
      if (started) return true
      // D2: адрес с query/hash или вне белого списка — отказ до любых действий.
      if (!startableHere()) return false
      started = true
      counterId = numeric
      ensureQueue()
      // init в очередь ДО вставки тега: порядок аргументов детерминирован,
      // даже если SDK встанет с кэша мгновенно.
      send([numeric, 'init', initOptions()])
      loadTag()
      return true
    },

    /**
     * Визит по форме SDK: ym(id, "hit", <url>, { referer: <адрес> }).
     * @param {string} path путь из белого списка, без query и hash.
     * @param {string} [referrer] свой путь или внешний адрес (уйдёт как origin).
     * @returns {boolean} принят ли хит.
     */
    hit: function (path, referrer) {
      if (!started || stopped || !isAllowedPath(path)) return false
      if (!deliverable()) return false
      var args = [counterId, 'hit', path]
      var ref = safeReferrer(referrer)
      if (ref) args.push({ referer: ref })
      ensureTag()
      return send(args)
    },

    /**
     * Цель по форме SDK: ym(id, "reachGoal", <имя>) — без params.
     * @param {string} name ровно landing_cta.
     * @returns {boolean} принята ли цель.
     */
    goal: function (name) {
      if (!started || stopped || name !== ALLOWED_GOAL) return false
      if (!deliverable()) return false
      ensureTag()
      return send([counterId, 'reachGoal', ALLOWED_GOAL])
    },

    /**
     * Выключает счётчик и запрещает новые хиты/цели до перезагрузки страницы.
     * До onload: init аннулируется, тег убирается, в очереди остаётся destruct
     * на случай гонки. После onload: только destruct (очередь SDK не трогаем).
     * @returns {boolean} был ли запущен счётчик (иначе выключать нечего).
     */
    stop: function () {
      if (stopped) return false
      stopped = true
      if (!started) return false
      if (sdkLoaded) {
        send([counterId, 'destruct'])
        eraseIdentifier(counterId)
        return true
      }
      // onLoad ещё не отработан, но гонка возможна: классический скрипт
      // выполняется синхронно по мере загрузки, а load — отдельная задача
      // очереди событий, поэтому SDK мог дочитать очередь ДО нашего обработчика
      // (и window.ym при этом остаётся тем же стендом — идентичность ничего не
      // доказывает). Значит делаем оба: аннулируем свои незаписанные команды и
      // убираем тег, но в очереди оставляем destruct — дочитает её живой SDK,
      // счётчик остановится; не дочитает (тег снят) — инициализации не будет.
      discardQueued(window.ym)
      if (tagEl && tagEl.parentNode) tagEl.parentNode.removeChild(tagEl)
      send([counterId, 'destruct'])
      eraseIdentifier(counterId)
      return true
    },
  }

  // Повторное подключение тега не должно терять состояние первого.
  if (window.SmyslitchCounter) return
  window.SmyslitchCounter = api
})()
