/* ============================================================================
   X Spark Library — Prompt Engineering page
   ----------------------------------------------------------------------------
   Loads data/prompts.json and renders the 22 prompt categories with:
     - per-prompt copy buttons (prompt text only)
     - live search (debounced, "?q=" shareable, "/" to focus)
     - TOC scroll-spy + reading progress (same pattern as library.js)
     - "continue where you left off" + recently-copied list (localStorage,
       every access wrapped in try/catch; keys prefixed "xspark.prompts.")
   Vanilla JS only: no dependencies, no analytics, no external requests
   beyond the same-origin data/prompts.json fetch. Page-specific code lives
   here and in assets/prompts.css — library.css / library.js are untouched.
   ========================================================================== */
(function () {
  'use strict'

  var PREFIX = 'xspark.prompts.'
  var reduceMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  /* ------------------------------------------------------------------------
     Storage (localStorage may be blocked — e.g. private browsing — so
     every access is guarded and failure simply disables remembering)
     ------------------------------------------------------------------------ */
  function storeGet(key) {
    try {
      var raw = window.localStorage.getItem(PREFIX + key)
      return raw ? JSON.parse(raw) : null
    } catch (e) {
      return null
    }
  }
  function storeSet(key, value) {
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value))
    } catch (e) {
      /* storage unavailable: remembering is optional */
    }
  }
  function storeClearAll() {
    try {
      var keys = []
      for (var i = 0; i < window.localStorage.length; i++) {
        var k = window.localStorage.key(i)
        if (k && k.indexOf(PREFIX) === 0) keys.push(k)
      }
      keys.forEach(function (k) {
        try {
          window.localStorage.removeItem(k)
        } catch (e) {}
      })
    } catch (e) {}
  }

  /* ------------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------------ */
  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }
  /* Case-insensitive matching that ignores extra whitespace (and treats
     curly quotes/apostrophes as their straight equivalents). */
  function normalize(text) {
    return String(text == null ? '' : text)
      .toLowerCase()
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/\s+/g, ' ')
      .trim()
  }
  function termsFromQuery(query) {
    var n = normalize(query)
    return n ? n.split(' ') : []
  }
  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }

  /* Highlight search terms in plain text (returns safe HTML). */
  function highlightPlain(text, terms) {
    if (!terms.length) return escapeHtml(text)
    var sorted = terms.slice().sort(function (a, b) {
      return b.length - a.length
    })
    var pattern = sorted
      .map(function (t) {
        return escapeRegExp(t).replace(/\s+/g, '\\s+')
      })
      .join('|')
    var re = new RegExp(pattern, 'gi')
    var out = ''
    var last = 0
    var m
    while ((m = re.exec(text))) {
      out += escapeHtml(text.slice(last, m.index))
      out += '<mark class="prompts-mark">' + escapeHtml(m[0]) + '</mark>'
      last = m.index + m[0].length
      if (m[0].length === 0) re.lastIndex++
    }
    out += escapeHtml(text.slice(last))
    return out
  }

  /* Prompt paragraphs: keep [PLACEHOLDER] tokens as pills, highlight
     search terms inside everything (tokens included). */
  function promptHtml(text, terms) {
    return text
      .split(/(\[[^\]]*\])/g)
      .map(function (part) {
        if (part.charAt(0) === '[' && part.charAt(part.length - 1) === ']') {
          return '<span class="prompts-token">' + highlightPlain(part, terms) + '</span>'
        }
        return highlightPlain(part, terms)
      })
      .join('')
  }

  var ICON_COPY =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="12" height="12" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>'
  var ICON_CHECK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 6L9 17l-5-5"></path></svg>'

  /* ------------------------------------------------------------------------
     Page state + DOM refs (filled in boot)
     ------------------------------------------------------------------------ */
  var els = {}
  var promptsById = {}
  var catById = {}
  var cards = [] // {prompt, cat, el, catEl, tocLi, hay, titleEl, bodyEl, useEl}
  var spyItems = [] // {id, link, el}
  var totalPrompts = 0
  var currentTerms = []
  var activeSpyId = null
  var progressText = null
  var progressBar = null
  var scrollTicking = false
  var saveTimer = null
  var savedQuery = null

  function announce(message) {
    if (!els.live) return
    els.live.textContent = ''
    window.setTimeout(function () {
      els.live.textContent = message
    }, 30)
  }

  /* ------------------------------------------------------------------------
     Rendering
     ------------------------------------------------------------------------ */
  function cardHtml(p, cat) {
    var paras = p.prompt
      .split('\n\n')
      .map(function (para) {
        return '<p class="prompts-text">' + promptHtml(para, []) + '</p>'
      })
      .join('')
    return (
      '<article class="lib-card prompts-card" id="prompt-' +
      p.id +
      '" data-prompt-id="' +
      p.id +
      '" tabindex="-1" aria-labelledby="prompt-' +
      p.id +
      '-title">' +
      '<div class="prompts-card__head">' +
      '<h3 class="lib-card__h prompts-card__title" id="prompt-' +
      p.id +
      '-title"><span class="prompts-card__id" aria-hidden="true">' +
      p.id +
      '</span><span class="prompts-card__title-text">' +
      escapeHtml(p.title) +
      '</span></h3>' +
      '<button type="button" class="prompts-copy" data-copy-id="' +
      p.id +
      '" aria-label="Copy prompt ' +
      p.id +
      ': ' +
      escapeHtml(p.title) +
      '">' +
      ICON_COPY +
      '<span class="prompts-copy__label">Copy</span></button>' +
      '</div>' +
      '<div class="prompts-card__body">' +
      paras +
      '</div>' +
      '<p class="prompts-usewhen"><span class="prompts-usewhen__label">Use when:</span> <span class="prompts-usewhen__text">' +
      escapeHtml(p.useWhen) +
      '</span></p>' +
      '</article>'
    )
  }

  function sectionHtml(cat) {
    var cardsHtml = cat.prompts
      .map(function (p) {
        return cardHtml(p, cat)
      })
      .join('')
    return (
      '<section class="lib-section prompts-cat" id="cat-' +
      cat.slug +
      '" data-category-id="' +
      cat.id +
      '" aria-labelledby="cat-' +
      cat.slug +
      '-h">' +
      '<p class="lib-eyebrow"><span class="n">' +
      escapeHtml(cat.id) +
      '</span><span>' +
      escapeHtml(cat.title) +
      '</span></p>' +
      '<h2 class="lib-h2" id="cat-' +
      cat.slug +
      '-h">' +
      escapeHtml(cat.title) +
      '</h2>' +
      (cat.intro
        ? '<p class="lib-p prompts-intro">' + escapeHtml(cat.intro) + '</p>'
        : '') +
      '<div class="prompts-list">' +
      cardsHtml +
      '</div></section>'
    )
  }

  /* Optional guide blocks, rendered only when the JSON provides them. */
  function guideBlock(title, value) {
    if (typeof value !== 'string' || !value) return ''
    return (
      '<h3 class="lib-h3">' +
      escapeHtml(title) +
      '</h3>' +
      value
        .split('\n\n')
        .map(function (para) {
          return '<p class="lib-p">' + escapeHtml(para) + '</p>'
        })
        .join('')
    )
  }

  function guideHtml(data) {
    var guide = data.guide
    if (!guide) return ''
    var html =
      '<section class="lib-section prompts-guide" id="guide" aria-labelledby="guide-h">' +
      '<p class="lib-eyebrow"><span class="n">G</span><span>About this repository</span></p>' +
      '<h2 class="lib-h2" id="guide-h">About this repository</h2>'
    if (guide.purpose) {
      html += '<p class="lib-p"><strong>Purpose.</strong> ' + escapeHtml(guide.purpose) + '</p>'
    }
    if (guide.audience) {
      html += '<p class="lib-p"><strong>Audience.</strong> ' + escapeHtml(guide.audience) + '</p>'
    }
    if (guide.repositoryStructure) {
      html +=
        '<p class="lib-p"><strong>Repository structure.</strong> ' +
        escapeHtml(guide.repositoryStructure) +
        ' (as stated in the source PDF)</p>'
    }
    html += guideBlock('How to add new prompts to the repository', guide.howToAddNewPrompts)
    html += guideBlock('Areas to consider adding', guide.areasToConsiderAdding)
    html += guideBlock('Maintenance principle', guide.maintenancePrinciple)
    if (data.meta && data.meta.countNote) {
      html += '<p class="lib-p">' + escapeHtml(data.meta.countNote) + '</p>'
    }
    return html + '</section>'
  }

  function render(data) {
    if (!data || !Array.isArray(data.categories)) {
      throw new Error('Unexpected prompts.json shape')
    }
    data.categories.forEach(function (cat) {
      catById[cat.id] = cat
      cat.prompts.forEach(function (p) {
        p.categoryId = cat.id
        promptsById[p.id] = p
        totalPrompts++
      })
    })

    /* TOC (categories + guide appendix, mirroring the Glossary pattern) */
    var tocHtml = data.categories
      .map(function (cat) {
        return (
          '<li data-toc-cat="' +
          cat.id +
          '"><a href="#cat-' +
          cat.slug +
          '" class="lib-toc__link"><span class="lib-toc__n">' +
          escapeHtml(cat.id) +
          '</span><span>' +
          escapeHtml(cat.title) +
          '</span></a></li>'
        )
      })
      .join('')
    if (data.guide) {
      tocHtml +=
        '<li class="lib-toc__group" data-toc-guide="1"><ul class="lib-toc__list"><li>' +
        '<a href="#guide" class="lib-toc__link"><span class="lib-toc__n">G</span><span>About this repository</span></a>' +
        '</li></ul></li>'
    }
    els.tocList.innerHTML = tocHtml

    /* Sections */
    els.root.innerHTML =
      data.categories.map(sectionHtml).join('') + guideHtml(data)
    els.status.hidden = true

    /* Cache element handles + normalised search haystacks */
    cards = []
    Array.prototype.forEach.call(els.root.querySelectorAll('.prompts-card'), function (el) {
      var p = promptsById[el.getAttribute('data-prompt-id')]
      if (!p) return
      var cat = catById[p.categoryId]
      cards.push({
        prompt: p,
        cat: cat,
        el: el,
        catEl: el.closest('.prompts-cat'),
        tocLi: els.tocList.querySelector('[data-toc-cat="' + p.categoryId + '"]'),
        hay: normalize(p.title + ' ' + p.prompt + ' ' + p.useWhen + ' ' + (cat ? cat.title : '')),
        titleEl: el.querySelector('.prompts-card__title-text'),
        bodyEl: el.querySelector('.prompts-card__body'),
        useEl: el.querySelector('.prompts-usewhen__text'),
      })
    })

    /* Scroll-spy items + reading-progress handles */
    spyItems = Array.prototype.slice
      .call(document.querySelectorAll('.lib-toc__link'))
      .map(function (link) {
        var href = link.getAttribute('href') || ''
        return href.charAt(0) === '#'
          ? { id: href.slice(1), link: link, el: document.getElementById(href.slice(1)) }
          : null
      })
      .filter(function (x) {
        return x && x.el
      })
    var progressEl = document.querySelector('.lib-toc__progress')
    progressBar = progressEl ? progressEl.querySelector('.lib-toc__bar > i') : null
    progressText = null
    if (progressEl) {
      for (var i = 0; i < progressEl.childNodes.length; i++) {
        if (progressEl.childNodes[i].nodeType === 3) {
          progressText = progressEl.childNodes[i]
          break
        }
      }
    }

    /* Hero stats from the real data */
    if (els.statPrompts) els.statPrompts.textContent = String(totalPrompts)
    if (els.statCategories) els.statCategories.textContent = String(data.categories.length)
    if (els.statTokens) {
      var seen = {}
      var nTokens = 0
      data.categories.forEach(function (cat) {
        cat.prompts.forEach(function (p) {
          ;(p.placeholders || []).forEach(function (t) {
            if (!seen[t]) {
              seen[t] = 1
              nTokens++
            }
          })
        })
      })
      els.statTokens.textContent = String(nTokens)
    }

    /* Restore the last search (URL ?q= wins over the saved query) */
    var urlQ = null
    try {
      urlQ = new URLSearchParams(window.location.search).get('q')
    } catch (e) {}
    var initial = urlQ !== null ? urlQ : storeGet('query')
    if (typeof initial !== 'string') initial = ''
    els.search.value = initial
    applySearch(initial, false)

    renderResume()
    measureSpy()
  }

  function renderCardText(card) {
    var paras = card.prompt.prompt
      .split('\n\n')
      .map(function (para) {
        return '<p class="prompts-text">' + promptHtml(para, currentTerms) + '</p>'
      })
      .join('')
    card.bodyEl.innerHTML = paras
    card.titleEl.innerHTML = highlightPlain(card.prompt.title, currentTerms)
    card.useEl.innerHTML = highlightPlain(card.prompt.useWhen, currentTerms)
  }

  /* ------------------------------------------------------------------------
     Search + filtering
     ------------------------------------------------------------------------ */
  function syncUrl(query) {
    try {
      var u = new URL(window.location.href)
      if (query) u.searchParams.set('q', query)
      else u.searchParams.delete('q')
      window.history.replaceState(null, '', u.pathname + u.search + u.hash)
    } catch (e) {}
  }

  function applySearch(query, save) {
    currentTerms = termsFromQuery(query)
    var visible = 0
    var perCat = {}
    cards.forEach(function (card) {
      var show =
        currentTerms.length === 0 ||
        currentTerms.every(function (t) {
          return card.hay.indexOf(t) !== -1
        })
      card.el.hidden = !show
      if (show) {
        visible++
        perCat[card.prompt.categoryId] = (perCat[card.prompt.categoryId] || 0) + 1
        renderCardText(card)
      }
    })
    /* Hide categories (and their TOC entries) with no matches */
    Object.keys(catById).forEach(function (catId) {
      var has = !!perCat[catId]
      var first = cards.filter(function (c) {
        return c.prompt.categoryId === catId
      })[0]
      if (first) {
        if (first.catEl) first.catEl.hidden = !has
        if (first.tocLi) first.tocLi.hidden = !has
      }
    })
    /* The guide only makes sense with no active search */
    var guideEl = document.getElementById('guide')
    if (guideEl) guideEl.hidden = currentTerms.length > 0
    var guideLi = els.tocList.querySelector('[data-toc-guide]')
    if (guideLi) guideLi.hidden = currentTerms.length > 0

    els.count.textContent = currentTerms.length
      ? visible + ' of ' + totalPrompts + ' prompts'
      : totalPrompts + ' prompts in ' + Object.keys(catById).length + ' categories'
    els.empty.hidden = !(currentTerms.length && visible === 0)

    if (save) storeSet('query', query)
    syncUrl(query)
  }

  /* ------------------------------------------------------------------------
     Copy (prompt text only)
     ------------------------------------------------------------------------ */
  function fallbackCopy(text) {
    var ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, text.length)
    var ok = false
    try {
      ok = document.execCommand('copy')
    } catch (e) {
      ok = false
    }
    document.body.removeChild(ta)
    return ok
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () {
          done(true)
        },
        function () {
          done(fallbackCopy(text))
        }
      )
    } else {
      done(fallbackCopy(text))
    }
  }

  function savePromptState(p) {
    var cat = catById[p.categoryId]
    storeSet('lastPrompt', {
      id: p.id,
      title: p.title,
      categoryId: p.categoryId,
      categoryTitle: cat ? cat.title : '',
    })
    if (cat) {
      storeSet('lastCategory', { id: cat.id, slug: cat.slug, title: cat.title })
    }
  }

  function handleCopyClick(e) {
    var btn = e.target.closest ? e.target.closest('.prompts-copy') : null
    if (!btn) return
    var p = promptsById[btn.getAttribute('data-copy-id')]
    if (!p) return
    copyText(p.prompt, function (ok) {
      if (!ok) {
        announce('Copy failed for prompt ' + p.id + '. Select the prompt text and copy it manually.')
        return
      }
      if (btn._copyTimer) window.clearTimeout(btn._copyTimer)
      btn.classList.add('prompts-copy--done')
      btn.innerHTML = ICON_CHECK + '<span class="prompts-copy__label">Copied</span>'
      btn._copyTimer = window.setTimeout(function () {
        btn.classList.remove('prompts-copy--done')
        btn.innerHTML = ICON_COPY + '<span class="prompts-copy__label">Copy</span>'
      }, 1500)
      announce('Copied prompt ' + p.id + ': ' + p.title)

      savePromptState(p)
      var recent = storeGet('recent') || []
      recent = recent.filter(function (r) {
        return r.id !== p.id
      })
      recent.unshift({ id: p.id, title: p.title })
      storeSet('recent', recent.slice(0, 5))
      renderResume()
    })
  }

  /* ------------------------------------------------------------------------
     Remember / continue
     ------------------------------------------------------------------------ */
  function renderResume() {
    var last = storeGet('lastPrompt')
    var valid = last && promptsById[last.id] ? last : null
    var recent = (storeGet('recent') || []).filter(function (r) {
      return promptsById[r.id]
    })
    /* Capture the banner target now: later scroll saves may update storage,
       but Continue must go where the banner text says. */
    els.resumeId = valid ? valid.id : null
    els.resumeTextWrap.hidden = !valid
    if (valid) {
      els.resumeTitle.textContent = valid.id + ' ' + valid.title
    }
    els.recentWrap.hidden = !recent.length
    els.recentList.innerHTML = recent
      .map(function (r) {
        return (
          '<li><button type="button" class="prompts-recent__btn" data-goto="' +
          r.id +
          '" aria-label="Go to prompt ' +
          r.id +
          ': ' +
          escapeHtml(r.title) +
          '"><span class="prompts-recent__id">' +
          r.id +
          '</span>' +
          escapeHtml(r.title) +
          '</button></li>'
        )
      })
      .join('')
    els.resume.hidden = !(valid || recent.length)
  }

  function findCard(id) {
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].prompt.id === id) return cards[i]
    }
    return null
  }

  function goToPrompt(id) {
    var card = findCard(id)
    if (!card) return
    if (card.el.hidden || (card.catEl && card.catEl.hidden)) {
      els.search.value = ''
      applySearch('', false)
    }
    savePromptState(card.prompt)
    try {
      var u = new URL(window.location.href)
      u.hash = 'prompt-' + id
      window.history.replaceState(null, '', u.pathname + u.search + u.hash)
    } catch (e) {}
    card.el.classList.remove('prompts-card--flash')
    void card.el.offsetWidth /* restart the flash animation */
    card.el.classList.add('prompts-card--flash')
    try {
      card.el.focus({ preventScroll: true })
    } catch (e) {
      card.el.focus()
    }
    /* Scroll last: a focus call mid-animation can cancel a smooth scroll. */
    card.el.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    })
    window.setTimeout(function () {
      card.el.classList.remove('prompts-card--flash')
    }, 1700)
    announce('Showing prompt ' + id + ': ' + card.prompt.title)
  }

  function clearSavedState() {
    storeClearAll()
    els.search.value = ''
    applySearch('', false)
    renderResume()
    announce('Saved view cleared. Starting fresh.')
  }

  /* The visible card nearest the top of the viewport (scroll-spy line). */
  function nearestCard() {
    var best = null
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i]
      if (card.el.hidden || (card.catEl && card.catEl.hidden)) continue
      var top = card.el.getBoundingClientRect().top
      if (top <= 160) {
        best = card
      } else {
        if (!best) best = card
        break
      }
    }
    return best
  }

  function saveScrollState() {
    if (!cards.length) return
    storeSet('scrollY', window.scrollY || window.pageYOffset || 0)
    var card = nearestCard()
    if (card) savePromptState(card.prompt)
  }

  /* ------------------------------------------------------------------------
     TOC scroll-spy + reading progress (mirrors library.js initToc)
     ------------------------------------------------------------------------ */
  function keepActiveVisible(link) {
    if (window.matchMedia('(min-width: 1024px)').matches) return
    link.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  }

  function measureSpy() {
    var line = 140
    var current = null
    spyItems.forEach(function (item) {
      if (item.el.hidden) return
      if (item.el.getBoundingClientRect().top <= line) current = item
    })
    if (current && current.id !== activeSpyId) {
      var hadActive = activeSpyId !== null
      activeSpyId = current.id
      spyItems.forEach(function (item) {
        if (item.id === activeSpyId) item.link.setAttribute('aria-current', 'true')
        else item.link.removeAttribute('aria-current')
      })
      /* First measure runs on page load: mark the chip without scrolling.
         Only follow the reader's own scrolling after that. */
      if (hadActive) keepActiveVisible(current.link)
    }
    if (progressText) {
      var scrollable = document.documentElement.scrollHeight - window.innerHeight
      var pct = scrollable > 0 ? Math.min(100, ((window.scrollY || 0) / scrollable) * 100) : 0
      progressText.nodeValue = Math.round(pct) + '% READ'
      if (progressBar) progressBar.style.width = pct + '%'
    }
  }

  function onScroll() {
    if (scrollTicking) return
    scrollTicking = true
    window.requestAnimationFrame(function () {
      measureSpy()
      scrollTicking = false
    })
    if (saveTimer) window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(saveScrollState, 200) /* after scrolling stops */
  }

  /* ------------------------------------------------------------------------
     Error state
     ------------------------------------------------------------------------ */
  function showError() {
    els.status.hidden = false
    els.status.innerHTML =
      '<p role="alert">The prompts could not be loaded from <code>data/prompts.json</code>. ' +
      'Serve this folder over a local web server (for example <code>python3 -m http.server</code> ' +
      'in the project root) rather than opening the file directly, then try again.</p>' +
      '<button type="button" class="lib-chip prompts-status__btn" id="prompts-retry">Try again</button>'
    var btn = document.getElementById('prompts-retry')
    if (btn) {
      btn.addEventListener('click', function () {
        window.location.reload()
      })
    }
    els.count.textContent = ''
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */
  function boot() {
    els.search = document.getElementById('prompts-search')
    els.count = document.getElementById('prompts-count')
    els.status = document.getElementById('prompts-status')
    els.root = document.getElementById('prompts-root')
    els.empty = document.getElementById('prompts-empty')
    els.clearSearch = document.getElementById('prompts-clear')
    els.tocList = document.getElementById('prompts-toc-list')
    els.resume = document.getElementById('prompts-resume')
    els.resumeTextWrap = document.getElementById('prompts-resume-textwrap')
    els.resumeTitle = document.getElementById('prompts-resume-title')
    els.resumeGo = document.getElementById('prompts-resume-go')
    els.resumeClear = document.getElementById('prompts-resume-clear')
    els.recentWrap = document.getElementById('prompts-recent')
    els.recentList = document.getElementById('prompts-recent-list')
    els.live = document.getElementById('prompts-live')
    els.statPrompts = document.getElementById('prompts-stat-prompts')
    els.statCategories = document.getElementById('prompts-stat-categories')
    els.statTokens = document.getElementById('prompts-stat-tokens')
    if (!els.search || !els.root) return

    /* Search: debounced live filtering */
    var debounceTimer = null
    els.search.addEventListener('input', function () {
      if (debounceTimer) window.clearTimeout(debounceTimer)
      debounceTimer = window.setTimeout(function () {
        applySearch(els.search.value, true)
      }, 150)
    })
    if (els.clearSearch) {
      els.clearSearch.addEventListener('click', function () {
        els.search.value = ''
        applySearch('', true)
        els.search.focus()
      })
    }

    /* "/" focuses search (unless already typing somewhere) */
    document.addEventListener('keydown', function (e) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      var t = e.target
      var tag = t && t.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) {
        return
      }
      e.preventDefault()
      els.search.focus()
      if (els.search.select) els.search.select()
    })

    /* Copy buttons (delegated) */
    els.root.addEventListener('click', handleCopyClick)

    /* Continue / dismiss / recently-copied */
    els.resumeGo.addEventListener('click', function () {
      if (els.resumeId) goToPrompt(els.resumeId)
    })
    els.resumeClear.addEventListener('click', clearSavedState)
    els.recentList.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-goto]') : null
      if (btn) goToPrompt(btn.getAttribute('data-goto'))
    })

    /* Scroll-spy + remembering where the reader stopped */
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    window.addEventListener('pagehide', saveScrollState)

    if (!window.fetch) {
      showError()
      return
    }
    window
      .fetch('/library/data/prompts.json', { headers: { Accept: 'application/json' } })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status)
        return res.json()
      })
      .then(render)
      .catch(showError)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot)
  } else {
    boot()
  }
})()
