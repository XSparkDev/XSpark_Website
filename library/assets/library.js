/* ============================================================================
   X Spark Library — standalone interaction layer
   ----------------------------------------------------------------------------
   This file replaces the three React client components the Next.js original
   used (LibraryBrowser, DocShell, ExplainProvider) with plain DOM code:

     1. Hub browser .......... search + category filter + result count
     2. Document shell ....... table-of-contents scroll-spy + reading progress
     3. Explainer popovers ... the "?" term explanations, incl. mobile sheet

   No framework, no build step, no dependencies. Everything degrades to the
   server-rendered HTML if this file fails to load.
   ========================================================================== */
(function () {
  'use strict'

  var reduceMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  /* ========================================================================
     1. HUB BROWSER
     ===================================================================== */

  function initBrowser() {
    var root = document.querySelector('.lib-filters')
    if (!root) return

    var input = root.querySelector('.lib-search input[type="search"]')
    var chips = Array.prototype.slice.call(root.querySelectorAll('.lib-chip'))
    var countEl = document.querySelector('.lib-count')
    var listEl = document.querySelector('.lib-doclist')
    if (!input || !chips.length || !listEl) return

    var cards = Array.prototype.slice.call(listEl.querySelectorAll('.lib-doccard'))
    if (!cards.length) return

    var category = null
    var query = ''

    var emptyEl = document.createElement('p')
    emptyEl.className = 'lib-empty'
    emptyEl.style.display = 'none'
    if (countEl && countEl.parentNode) {
      countEl.parentNode.insertBefore(emptyEl, countEl.nextSibling)
    } else {
      listEl.parentNode.insertBefore(emptyEl, listEl)
    }

    function apply() {
      var q = query.trim().toLowerCase()
      var shown = 0

      cards.forEach(function (card) {
        var cardCategory = (card.dataset.category || '').trim()
        var hay = (card.dataset.search || card.textContent || '').toLowerCase()
        var matches =
          (!category || cardCategory === category) && (!q || hay.indexOf(q) !== -1)
        card.style.display = matches ? '' : 'none'
        if (matches) shown++
      })

      if (countEl) {
        countEl.textContent =
          shown + ' of ' + cards.length + ' document' + (cards.length === 1 ? '' : 's')
      }

      if (shown === 0) {
        emptyEl.textContent =
          'No documents match \u201C' + query.trim() + '\u201D. Try a broader term, or clear the category filter.'
        emptyEl.style.display = ''
      } else {
        emptyEl.style.display = 'none'
      }
    }

    function syncChips() {
      chips.forEach(function (chip) {
        var label = (chip.textContent || '').trim()
        var isAll = label === 'All'
        var pressed = isAll ? category === null : label === category
        chip.setAttribute('aria-pressed', pressed ? 'true' : 'false')
      })
    }

    // Capture each card's category once (the label is inside the card).
    cards.forEach(function (card) {
      var catEl = card.querySelector('.lib-doccard__cat')
      card.dataset.category = catEl ? (catEl.textContent || '').trim() : ''
    })

    input.addEventListener('input', function () {
      query = input.value || ''
      apply()
    })

    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var label = (chip.textContent || '').trim()
        if (label === 'All') {
          category = null
        } else {
          category = category === label ? null : label
        }
        syncChips()
        apply()
      })
    })

    syncChips()
    apply()
  }

  /* ========================================================================
     2. DOCUMENT SHELL
     ===================================================================== */

  function initToc() {
    var toc = document.querySelector('.lib-toc')
    if (!toc) return

    var links = Array.prototype.slice.call(toc.querySelectorAll('.lib-toc__link'))
    if (!links.length) return

    var items = links
      .map(function (link) {
        var href = link.getAttribute('href') || ''
        if (href.charAt(0) !== '#') return null
        return { id: href.slice(1), link: link, el: document.getElementById(href.slice(1)) }
      })
      .filter(function (x) {
        return x && x.el
      })

    if (!items.length) return

    var progressEl = toc.querySelector('.lib-toc__progress')
    var barEl = progressEl ? progressEl.querySelector('.lib-toc__bar > i') : null
    var progressText = null
    if (progressEl) {
      for (var i = 0; i < progressEl.childNodes.length; i++) {
        if (progressEl.childNodes[i].nodeType === 3) {
          progressText = progressEl.childNodes[i]
          break
        }
      }
      if (!progressText) {
        progressText = document.createTextNode('0% READ')
        progressEl.insertBefore(progressText, progressEl.firstChild)
      }
    }

    var activeId = null
    var ticking = false

    function measure() {
      var line = 140
      var current = items[0].id

      for (var j = 0; j < items.length; j++) {
        if (items[j].el.getBoundingClientRect().top <= line) current = items[j].id
      }

      if (current !== activeId) {
        activeId = current
        items.forEach(function (item) {
          if (item.id === activeId) item.link.setAttribute('aria-current', 'true')
          else item.link.removeAttribute('aria-current')
        })
        keepActiveVisible()
      }

      if (progressText) {
        var scrollable = document.documentElement.scrollHeight - window.innerHeight
        var pct = scrollable > 0 ? Math.min(100, (window.scrollY / scrollable) * 100) : 0
        progressText.nodeValue = Math.round(pct) + '% READ'
        if (barEl) barEl.style.width = pct + '%'
      }
    }

    function keepActiveVisible() {
      if (window.matchMedia('(min-width: 1024px)').matches) return
      var active = toc.querySelector('[aria-current="true"]')
      if (active && active.scrollIntoView) {
        active.scrollIntoView({
          block: 'nearest',
          inline: 'center',
          behavior: reduceMotion ? 'auto' : 'smooth',
        })
      }
    }

    function onScroll() {
      if (ticking) return
      ticking = true
      window.requestAnimationFrame(function () {
        measure()
        ticking = false
      })
    }

    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
  }

  /* ========================================================================
     3. EXPLAINER POPOVERS
     ===================================================================== */

  var MOBILE_QUERY = '(max-width: 640px)'

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function initExplain() {
    var dataEl = document.getElementById('lib-explanations')
    var triggers = Array.prototype.slice.call(
      document.querySelectorAll('[data-explain-id]')
    )
    if (!dataEl || !triggers.length) return

    var data
    try {
      data = JSON.parse(dataEl.textContent || '{}')
    } catch (err) {
      return
    }
    if (!data || typeof data !== 'object') return

    var libRoot = document.querySelector('.lib')
    var activeId = null
    var pinned = false
    var expanded = false
    var returnFocusTo = null
    var hoverTimer = null
    var panel = null
    var scrim = null
    var sheetMql = window.matchMedia(MOBILE_QUERY)

    var orderIds = triggers.map(function (el) {
      return el.getAttribute('data-explain-id')
    })
    var order = orderIds.slice().sort(function (a, b) {
      var ra = data[a] && typeof data[a].order === 'number' ? data[a].order : Infinity
      var rb = data[b] && typeof data[b].order === 'number' ? data[b].order : Infinity
      if (ra !== rb) return ra - rb
      return orderIds.indexOf(a) - orderIds.indexOf(b)
    })

    function targetFor(id) {
      for (var i = 0; i < triggers.length; i++) {
        if (triggers[i].getAttribute('data-explain-id') === id) return triggers[i]
      }
      return null
    }

    function cancelHoverClose() {
      if (hoverTimer !== null) {
        window.clearTimeout(hoverTimer)
        hoverTimer = null
      }
    }

    function scheduleHoverClose() {
      if (pinned) return
      cancelHoverClose()
      hoverTimer = window.setTimeout(function () {
        close(false)
      }, 220)
    }

    function syncTriggers() {
      triggers.forEach(function (el) {
        var isActive = el.getAttribute('data-explain-id') === activeId
        if (isActive) el.setAttribute('data-active', 'true')
        else el.removeAttribute('data-active')
        el.setAttribute('aria-expanded', isActive ? 'true' : 'false')
      })
    }

    function ensurePanel() {
      if (panel) return
      panel = document.createElement('div')
      panel.setAttribute('role', 'dialog')
      panel.setAttribute('aria-live', 'polite')
      panel.tabIndex = -1
      panel.addEventListener('pointerenter', cancelHoverClose)
      panel.addEventListener('pointerleave', scheduleHoverClose)
      panel.addEventListener('focusin', function () {
        pinned = true
      })
      panel.addEventListener('click', onPanelClick)
      document.body.appendChild(panel)
    }

    function entryFor(id) {
      return data[id] || null
    }

    function currentIndex() {
      return order.indexOf(activeId)
    }

    function navIds() {
      var index = currentIndex()
      return {
        index: index,
        previous: index > 0 ? order[index - 1] : null,
        next: index >= 0 && index < order.length - 1 ? order[index + 1] : null,
      }
    }

    function blocksHtml(entry) {
      var out = ''
      if (entry.why) out += block('Why it matters', entry.why)
      if (entry.example) out += block('For example', entry.example)
      if (entry.connects) out += block('How it connects', entry.connects)
      if (entry.pitfall) out += block('Watch out for', entry.pitfall)
      return out
    }

    function block(label, body) {
      return (
        '<section><h3>' +
        escapeHtml(label) +
        '</h3><p>' +
        escapeHtml(body) +
        '</p></section>'
      )
    }

    function render() {
      if (!activeId) return
      ensurePanel()

      var entry = entryFor(activeId)
      var nav = navIds()
      var headingId = 'explain-title-' + activeId
      var hasDetail = Boolean(
        entry && (entry.why || entry.example || entry.connects || entry.pitfall)
      )
      var sheet = sheetMql.matches

      panel.className = 'lib-pop' + (sheet ? ' lib-pop--sheet' : '')
      panel.setAttribute('aria-labelledby', headingId)
      if (sheet && pinned) panel.setAttribute('aria-modal', 'true')
      else panel.removeAttribute('aria-modal')

      var html = ''
      html += '<div class="lib-pop__head">'
      html += '<span class="lib-pop__kicker">Explainer</span>'
      if (nav.index >= 0 && order.length > 1) {
        html +=
          '<span class="lib-pop__progress">' +
          (nav.index + 1) +
          ' of ' +
          order.length +
          '</span>'
      }
      html +=
        '<button type="button" class="lib-pop__close" aria-label="Close explanation">\u00D7</button>'
      html += '</div>'

      if (!entry) {
        html +=
          '<h2 class="lib-pop__title" id="' +
          headingId +
          '">No explanation yet</h2>' +
          '<p class="lib-pop__summary">This phrase is marked for explanation but the copy hasn\u2019t been written yet.</p>'
      } else {
        html +=
          '<h2 class="lib-pop__title" id="' +
          headingId +
          '">' +
          escapeHtml(entry.label) +
          '</h2>'
        if (entry.section) {
          html += '<p class="lib-pop__where">' + escapeHtml(entry.section) + '</p>'
        }
        html += '<p class="lib-pop__summary">' + escapeHtml(entry.summary) + '</p>'

        if (entry.definitions && entry.definitions.length) {
          html += '<dl class="lib-pop__defs">'
          entry.definitions.forEach(function (def) {
            html +=
              '<div><dt>' +
              escapeHtml(def.term) +
              '</dt><dd>' +
              escapeHtml(def.meaning) +
              '</dd></div>'
          })
          html += '</dl>'
        }

        if (hasDetail) {
          html +=
            '<button type="button" class="lib-pop__more" aria-expanded="' +
            (expanded ? 'true' : 'false') +
            '">' +
            (expanded ? 'Less detail' : 'More detail') +
            '</button>'
          if (expanded) {
            html += '<div class="lib-pop__detail">' + blocksHtml(entry) + '</div>'
          }
        }

        if (entry.related && entry.related.length) {
          html += '<p class="lib-pop__related">'
          entry.related.forEach(function (rel) {
            html +=
              '<a href="' +
              escapeHtml(rel.href) +
              '" class="lib-link">' +
              escapeHtml(rel.label) +
              '</a>'
          })
          html += '</p>'
        }
      }

      html += '<div class="lib-pop__foot">'
      html +=
        '<button type="button" class="lib-pop__nav" data-nav="previous"' +
        (nav.previous ? '' : ' disabled') +
        '>\u2190 Previous</button>'
      html +=
        '<button type="button" class="lib-pop__nav" data-nav="next"' +
        (nav.next ? '' : ' disabled') +
        '>Next \u2192</button>'
      html += '</div>'

      panel.innerHTML = html

      if (sheet && pinned) ensureScrim()
      else removeScrim()

      place()
    }

    function ensureScrim() {
      if (scrim) return
      scrim = document.createElement('div')
      scrim.className = 'lib-pop__scrim'
      scrim.addEventListener('click', function () {
        close()
      })
      document.body.insertBefore(scrim, panel)
    }

    function removeScrim() {
      if (!scrim) return
      scrim.parentNode && scrim.parentNode.removeChild(scrim)
      scrim = null
    }

    function place() {
      if (!panel || !activeId) return
      if (sheetMql.matches) {
        panel.style.top = ''
        panel.style.left = ''
        panel.style.width = ''
        return
      }
      var anchor = targetFor(activeId)
      if (!anchor) return

      var a = anchor.getBoundingClientRect()
      var width = Math.min(380, window.innerWidth - 24)
      var height = panel.offsetHeight
      var gap = 10
      var navHeight = 60
      if (libRoot) {
        var navVar = parseInt(
          getComputedStyle(libRoot).getPropertyValue('--lib-nav-h'),
          10
        )
        if (!isNaN(navVar)) navHeight = navVar
      }
      var minTop = navHeight + 8
      var maxTop = Math.max(minTop, window.innerHeight - height - 12)
      var roomBelow = window.innerHeight - a.bottom - gap
      var roomAbove = a.top - gap - minTop
      var placeBelow = roomBelow >= height || roomBelow >= roomAbove
      var top = placeBelow
        ? Math.min(a.bottom + gap, maxTop)
        : Math.min(Math.max(minTop, a.top - gap - height), maxTop)
      var left = Math.min(
        Math.max(12, a.left + a.width / 2 - width / 2),
        window.innerWidth - width - 12
      )
      panel.style.top = top + 'px'
      panel.style.left = left + 'px'
      panel.style.width = width + 'px'
    }

    function revealTarget(id) {
      var anchor = targetFor(id)
      if (!anchor) return
      var details = anchor.closest('details:not([open])')
      if (details) details.setAttribute('open', '')

      var r = anchor.getBoundingClientRect()
      var margin = sheetMql.matches ? 240 : 140
      if (r.top >= margin && r.bottom <= window.innerHeight - margin) return

      var distance = Math.abs(r.top - window.innerHeight / 2)
      var behavior = distance > window.innerHeight * 2 || reduceMotion ? 'auto' : 'smooth'
      anchor.scrollIntoView({ block: 'center', behavior: behavior })
    }

    function open(id, source) {
      cancelHoverClose()
      if (source === 'commit') {
        returnFocusTo = targetFor(id)
        pinned = true
      }
      var changed = activeId !== id
      activeId = id
      if (changed) expanded = false
      syncTriggers()
      render()
      revealTarget(id)

      if (pinned && panel) panel.focus({ preventScroll: true })
    }

    function close(restoreFocus) {
      cancelHoverClose()
      var previousFocus = returnFocusTo
      activeId = null
      pinned = false
      expanded = false
      returnFocusTo = null
      syncTriggers()
      removeScrim()
      if (panel) {
        panel.parentNode && panel.parentNode.removeChild(panel)
        panel = null
      }
      if (restoreFocus !== false && previousFocus && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }

    function onPanelClick(event) {
      var target = event.target
      if (!(target instanceof Element)) return

      if (target.closest('.lib-pop__close')) {
        close()
        return
      }
      if (target.closest('.lib-pop__more')) {
        expanded = !expanded
        render()
        return
      }
      var navBtn = target.closest('.lib-pop__nav')
      if (navBtn) {
        var dir = navBtn.getAttribute('data-nav')
        var nav = navIds()
        var nextId = dir === 'previous' ? nav.previous : nav.next
        if (nextId) {
          returnFocusTo = targetFor(nextId)
          open(nextId, 'commit')
        }
      }
    }

    triggers.forEach(function (el) {
      var id = el.getAttribute('data-explain-id')
      el.addEventListener('click', function () {
        if (activeId === id) close()
        else open(id, 'commit')
      })
      el.addEventListener('pointerenter', function (event) {
        if (event.pointerType === 'mouse') open(id, 'pointer')
      })
      el.addEventListener('pointerleave', function (event) {
        if (event.pointerType === 'mouse') scheduleHoverClose()
      })
    })

    document.addEventListener('keydown', function (event) {
      if (!activeId) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
        return
      }
      if (!pinned) return
      var nav = navIds()
      if (event.key === 'ArrowRight' && nav.next) {
        open(nav.next, 'commit')
      } else if (event.key === 'ArrowLeft' && nav.previous) {
        open(nav.previous, 'commit')
      } else if (event.key === 'Tab' && sheetMql.matches && panel) {
        var focusables = panel.querySelectorAll(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )
        if (!focusables.length) return
        var first = focusables[0]
        var last = focusables[focusables.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    })

    document.addEventListener('pointerdown', function (event) {
      if (!pinned || !panel) return
      var target = event.target
      if (panel.contains(target)) return
      if (target instanceof Element && target.closest('[data-explain-id]')) return
      if (scrim && scrim.contains(target)) return
      close(false)
    })

    window.addEventListener(
      'scroll',
      function () {
        if (activeId && panel && !sheetMql.matches) place()
      },
      { passive: true }
    )
    window.addEventListener(
      'resize',
      function () {
        if (activeId) render()
      },
      { passive: true }
    )
    if (sheetMql.addEventListener) {
      sheetMql.addEventListener('change', function () {
        if (activeId) render()
      })
    }
  }

  /* ========================================================================
     BOOT
     ===================================================================== */

  function boot() {
    initBrowser()
    initToc()
    initExplain()
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot)
  } else {
    boot()
  }
})()
