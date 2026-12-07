/* X Spark Library — AI Coding Skills and Agents (prompt-engineering.html).
   Reads /library/data/claude-skills.json and claude-agents.json (built by
   scripts/update-claude-skills.js). Display names come from names.js.
   Component content is untrusted: it only reaches the DOM through textContent or
   through markdown(), which escapes everything before adding its own tags. */
;(function () {
  'use strict'

  var DATA = '/library/data/'
  var PAGE = 30
  var SUGGESTIONS = 8
  var TYPES = { skills: 'Skill', agents: 'Agent' }
  var LABELS = { 'ai-research': 'AI Research', 'ai-maestro': 'AI Maestro', sap: 'SAP', git: 'Git', pocketbase: 'PocketBase', doordash: 'DoorDash', 'soft-eng-skills': 'Software Engineering', 'open-banking-io': 'Open Banking', 'api-graphql': 'API & GraphQL', 'data-ai': 'Data & AI', 'devops-infrastructure': 'DevOps & Infrastructure', 'blockchain-web3': 'Blockchain & Web3' }

  var skills = []
  var matches = []
  var shown = 0
  var state = { q: '', type: '', cat: '', sort: 'popular', side: '', skill: null }
  var option = -1
  var byId = {}
  var searchScroll = 0
  var mobile = window.matchMedia('(max-width: 860px)')
  var bundles = {}

  function $(id) { return document.getElementById(id) }
  function el(tag, props, children) {
    var node = document.createElement(tag)
    for (var k in props || {}) node[k] = props[k]
    ;(children || []).forEach(function (c) { if (c) node.append(c) })
    return node
  }
  function label(slug) {
    return LABELS[slug] || window.displayName(slug)
  }
  function safeUrl(url) { return /^https:\/\//i.test(url || '') ? url : null }
  function external(url, text, cls) {
    return safeUrl(url) ? el('a', { href: url, textContent: text, className: cls || '', target: '_blank', rel: 'noopener noreferrer' }) : null
  }
  var toastTimer
  function toast(message) {
    var box = $('skills-toast')
    box.textContent = message
    box.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { box.hidden = true }, 4500)
  }

  /* ------------------------------------------------------------------ bundles */
  function load(skill) {
    if (bundles[skill.id]) return Promise.resolve(bundles[skill.id])
    var url = DATA + skill.bundle.split('/').map(encodeURIComponent).join('/')
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.json()
    }).then(function (b) {
      var valid = b && b.id === skill.id && Array.isArray(b.files) && b.files.length && b.files.every(function (f) {
        return typeof f.path === 'string' && !/(^\/|\\|(^|\/)\.\.(\/|$))/.test(f.path) && (typeof f.text === 'string' || typeof f.base64 === 'string')
      })
      if (!valid) throw new Error('invalid skill bundle')
      return (bundles[skill.id] = b)
    })
  }
  function bytes(file) {
    if (typeof file.text === 'string') return new TextEncoder().encode(file.text)
    return Uint8Array.from(atob(file.base64), function (c) { return c.charCodeAt(0) })
  }

  var CRC = (function () {
    var table = []
    for (var n = 0; n < 256; n++) {
      var c = n
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table.push(c >>> 0)
    }
    return table
  })()
  function crc32(data) {
    var c = 0xffffffff
    for (var i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 255] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  /* Minimal uncompressed ZIP, keeping folders and the executable bit. */
  function zip(root, files) {
    var parts = []
    var central = []
    var offset = 0
    function record(size, fields) {
      var view = new DataView(new ArrayBuffer(size))
      fields.forEach(function (f) { view[f[0] === 2 ? 'setUint16' : 'setUint32'](f[1], f[2], true) })
      return new Uint8Array(view.buffer)
    }
    files.forEach(function (file) {
      var name = new TextEncoder().encode(root + '/' + file.path)
      var data = bytes(file)
      var crc = crc32(data)
      var local = record(30, [[4, 0, 0x04034b50], [2, 4, 20], [2, 6, 0x0800], [2, 12, 33], [4, 14, crc], [4, 18, data.length], [4, 22, data.length], [2, 26, name.length]])
      var mode = file.exec ? 0o100755 : 0o100644
      central.push(record(46, [[4, 0, 0x02014b50], [2, 4, 0x0314], [2, 6, 20], [2, 8, 0x0800], [2, 14, 33], [4, 16, crc], [4, 20, data.length], [4, 24, data.length], [2, 28, name.length], [4, 38, (mode << 16) >>> 0], [4, 42, offset]]), name)
      parts.push(local, name, data)
      offset += local.length + name.length + data.length
    })
    var size = central.reduce(function (n, p) { return n + p.length }, 0)
    var end = record(22, [[4, 0, 0x06054b50], [2, 8, files.length], [2, 10, files.length], [4, 12, size], [4, 16, offset]])
    return new Blob(parts.concat(central, [end]), { type: 'application/zip' })
  }

  function download(skill, button) {
    var severity = skill.securityScan && skill.securityScan.severity
    if (/^(HIGH|CRITICAL)$/.test(severity || '') && !window.confirm('The catalogue’s automated scan rates "' + skill.title + '" as ' + severity + ' risk.\n\nRead its content before using it. Download anyway?')) return
    button.disabled = true
    load(skill).then(function (b) {
      var base = skill.name.replace(/[^A-Za-z0-9._-]+/g, '-')
      var single = b.files.length === 1
      var blob = single ? new Blob([bytes(b.files[0])], { type: 'text/markdown' }) : zip(base, b.files)
      var filename = single ? base + (skill.type === 'skills' ? '-SKILL.md' : '.md') : base + '.zip'
      var url = URL.createObjectURL(blob)
      var a = el('a', { href: url, download: filename })
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(function () { URL.revokeObjectURL(url) }, 10000)
      toast('Downloading ' + filename)
    }).catch(function () {
      toast('Download failed. Check your connection or use the original source.')
    }).then(function () { button.disabled = false })
  }

  /* ----------------------------------------------------------------- markdown */
  function esc(text) {
    return String(text).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] })
  }
  function inline(text) {
    // Code spans and links are set aside so emphasis never rewrites them.
    var held = []
    function hold(html) { return '\u0001' + (held.push(html) - 1) + '\u0001' }
    var out = esc(text.replace(/\u0001/g, ''))
      .replace(/`([^`]+)`/g, function (_, c) { return hold('<code>' + c + '</code>') })
      .replace(/!?\[([^\]]*)\]\(([^()\s]+)(?:\s+&quot;.*?&quot;)?\)/g, function (_, t, u) {
        return /^(https?:\/\/|mailto:)/i.test(u) ? hold('<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + (t || u) + '</a>') : t
      })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>')
    function restore(s) { return s.replace(/\u0001(\d+)\u0001/g, function (_, i) { return restore(held[+i]) }) }
    return restore(out)
  }
  function markdown(source) {
    var lines = source.replace(/\r\n?/g, '\n').split('\n')
    var html = []
    var i = 0
    function code(until) {
      var body = []
      while (++i < lines.length && !until.test(lines[i])) body.push(lines[i])
      i++
      html.push('<pre><code>' + esc(body.join('\n')) + '</code></pre>')
    }
    function cells(line) { return line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/) }
    if (lines[0] === '---') code(/^---\s*$/)
    var blockStart = /^(\s*(```|~~~)|#{1,6}\s|\s*>|\s*([-*+]|\d+[.)])\s|\s*\|)/
    while (i < lines.length) {
      var line = lines[i]
      var m
      if ((m = line.match(/^\s*(```+|~~~+)/))) code(new RegExp('^\\s*' + m[1] + '+\\s*$'))
      else if ((m = line.match(/^(#{1,6})\s+(.*)/))) {
        var level = Math.min(m[1].length, 4)
        html.push('<h' + level + '>' + inline(m[2]) + '</h' + level + '>')
        i++
      } else if (/^\s*\|/.test(line) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] || '')) {
        var head = cells(line)
        var rows = []
        for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]))
        html.push('<div class="skills-table"><table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c) + '</th>' }).join('') + '</tr></thead><tbody>' +
          rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + inline(c) + '</td>' }).join('') + '</tr>' }).join('') + '</tbody></table></div>')
      } else if ((m = line.match(/^\s*([-*+]|\d+[.)])\s+/))) {
        var tag = /\d/.test(m[1]) ? 'ol' : 'ul'
        var items = []
        while (i < lines.length) {
          var item = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)/)
          if (item && /\d/.test(item[1]) === (tag === 'ol')) items.push(item[2])
          else if (!item && /^\s{2,}\S/.test(lines[i]) && !/^\s*(```|~~~)/.test(lines[i])) items[items.length - 1] += ' ' + lines[i].trim()
          else break
          i++
        }
        html.push('<' + tag + '>' + items.map(function (t) { return '<li>' + inline(t) + '</li>' }).join('') + '</' + tag + '>')
      } else if (/^\s*>/.test(line)) {
        var quote = []
        while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''))
        html.push('<blockquote>' + inline(quote.join(' ')) + '</blockquote>')
      } else if (!line.trim()) i++
      else {
        var para = [line]
        while (++i < lines.length && lines[i].trim() && !blockStart.test(lines[i])) para.push(lines[i])
        html.push('<p>' + inline(para.join(' ')) + '</p>')
      }
    }
    return html.join('')
  }

  /* ------------------------------------------------------------------ preview */
  /* ------------------------------------------------------------------ shared */
  function riskClass(skill) {
    var s = skill.securityScan
    return s && s.severity ? s.severity.toLowerCase().replace(/[^a-z]/g, '') : 'none'
  }
  function scanTag(skill) {
    var level = riskClass(skill)
    return el('span', { className: 'skills-tag skills-tag--' + level, textContent: level === 'none' ? 'Not scanned' : 'Scan: ' + level + ' risk' })
  }
  function licenceText(skill) {
    if (skill.licenseBasis === 'repository') return 'Not declared (repository: MIT)'
    return skill.license || 'Not declared'
  }
  function typeTag(item) {
    return el('span', { className: 'skills-tag ws-type ws-type--' + item.type, textContent: TYPES[item.type] })
  }
  function countText(item) {
    return item.installs == null ? 'Downloads not recorded' : item.installs.toLocaleString() + (item.installs === 1 ? ' download' : ' downloads')
  }
  function downloadButton(skill) {
    if (!skill.bundle) return null
    var button = el('button', { type: 'button', className: 'skills-btn skills-btn--main', textContent: 'Download ' + TYPES[skill.type] })
    button.onclick = function () { download(skill, button) }
    return button
  }
  function inScope(s) { return (!state.type || s.type === state.type) && (!state.cat || s.category === state.cat) }
  function matching(query) {
    var terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    return skills.filter(function (s) {
      return inScope(s) && terms.every(function (t) { return s.haystack.indexOf(t) !== -1 })
    })
  }
  function byName(a, b) { return a.title.localeCompare(b.title) || a.id.localeCompare(b.id) }
  var sorters = {
    // Items without a recorded count go last.
    popular: function (a, b) { return (b.installs == null ? -1 : b.installs) - (a.installs == null ? -1 : a.installs) || byName(a, b) },
    az: byName,
    za: function (a, b) { return byName(b, a) },
  }
  /* Matches in the name come first, each group in the chosen order. */
  function search(query, sort) {
    var found = matching(query).sort(sorters[sort])
    var q = query.toLowerCase().trim().replace(/[\s-]+/g, ' ')
    if (!q) return found
    function named(s) { return s.names.indexOf(q) !== -1 }
    return found.filter(named).concat(found.filter(function (s) { return !named(s) }))
  }

  /* ------------------------------------------------------------- suggestions */
  function popular() {
    var ranked = skills.filter(function (s) { return inScope(s) && s.installs != null }).sort(sorters.popular)
    if (state.type) return ranked.slice(0, SUGGESTIONS)
    // Under "All", show the leaders of both kinds.
    var half = SUGGESTIONS / 2
    return ranked.filter(function (s) { return s.type === 'skills' }).slice(0, half)
      .concat(ranked.filter(function (s) { return s.type === 'agents' }).slice(0, half))
      .sort(sorters.popular)
  }
  function renderSuggestions() {
    var typed = !!state.q.trim()
    var all = typed ? search(state.q, 'popular') : popular()
    var items = all.slice(0, SUGGESTIONS).map(function (s) {
      var li = el('li', { id: 'opt-' + s.id.replace(/[^A-Za-z0-9]/g, '-'), role: 'option' }, [
        el('span', { className: 'ws-result__top' }, [el('strong', { textContent: s.title }), typeTag(s), el('span', { className: 'skills-tag', textContent: label(s.category) }), el('small', { textContent: countText(s) })]),
        el('span', { className: 'ws-result__desc', textContent: s.description || 'No description provided.' }),
      ])
      li.onclick = function () { closeSuggestions(); go(s.id) }
      return li
    })
    if (all.length > items.length && typed) {
      var rest = el('li', { id: 'opt-all', role: 'option', className: 'ws-suggest__all', textContent: 'See all ' + all.length.toLocaleString() + ' results' })
      rest.onclick = function () { closeSuggestions() }
      items.push(rest)
    }
    $('suggest-title').textContent = typed ? (all.length ? 'Matching results' : 'No matches. Try a broader term or another category.') : 'Popular suggestions'
    $('suggest-list').textContent = ''
    $('suggest-list').append.apply($('suggest-list'), items)
    setOption(-1)
  }
  function setOption(next) {
    var items = $('suggest-list').children
    option = items.length ? (next + items.length + 1) % (items.length + 1) : -1
    if (option === items.length || next === -1) option = -1
    Array.prototype.forEach.call(items, function (li, i) { li.setAttribute('aria-selected', String(i === option)) })
    if (option >= 0) {
      $('skills-search').setAttribute('aria-activedescendant', items[option].id)
      items[option].scrollIntoView({ block: 'nearest' })
    } else $('skills-search').removeAttribute('aria-activedescendant')
  }
  function openSuggestions() {
    if (!skills.length) return
    if ($('suggest').hidden) renderSuggestions()
    $('suggest').hidden = false
    $('skills-search').setAttribute('aria-expanded', 'true')
  }
  function closeSuggestions() {
    $('suggest').hidden = true
    $('skills-search').setAttribute('aria-expanded', 'false')
    $('skills-search').removeAttribute('aria-activedescendant')
  }
  function searchKeys(e) {
    var isOpen = !$('suggest').hidden
    var count = $('suggest-list').children.length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!isOpen) return openSuggestions()
      var step = e.key === 'ArrowDown' ? 1 : -1
      var next = option < 0 ? (step > 0 ? 0 : count - 1) : option + step
      if (next >= 0 && next < count) setOption(next)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      flush()
      if (isOpen && option >= 0) $('suggest-list').children[option].click()
      else closeSuggestions()
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault()
      closeSuggestions()
    } else if (e.key === 'Tab') closeSuggestions()
  }
  var timer
  function flush() {
    clearTimeout(timer)
    if (state.q === $('skills-search').value) return
    state.q = $('skills-search').value
    renderResults()
    renderSuggestions()
  }

  /* ----------------------------------------------------------------- sidebar */
  function setSidebar(open) {
    $('ws').classList.toggle('is-open', open)
    $('side-open').setAttribute('aria-expanded', String(open))
    $('ws-side').inert = !open
    // The drawer covers the page on small screens.
    $('lib-content').inert = open && mobile.matches
  }
  function renderSidebar() {
    var needle = state.side.toLowerCase().trim()
    var list = skills.filter(function (s) {
      return inScope(s) && (!needle || s.names.indexOf(needle.replace(/-/g, ' ')) !== -1)
    }).sort(sorters[state.sort])
    var nodes = list.map(function (s) {
      var b = el('button', { type: 'button', title: s.title + ' · ' + TYPES[s.type] + ' · ' + label(s.category) + ' · ' + countText(s), tabIndex: -1 }, [
        el('span', { textContent: s.title }),
        state.type ? null : el('small', { className: 'ws-type--' + s.type, textContent: TYPES[s.type] }),
      ])
      b.dataset.id = s.id
      return el('li', {}, [b])
    })
    $('side-list').textContent = ''
    $('side-list').append.apply($('side-list'), nodes.length ? nodes : [el('li', { className: 'ws-list__empty', textContent: 'No names match.' })])
    $('side-count').textContent = list.length.toLocaleString()
    markCurrent()
  }
  /* One tab stop for the whole list; arrow keys move within it. */
  function markCurrent() {
    var current = null
    var buttons = $('side-list').querySelectorAll('button')
    Array.prototype.forEach.call(buttons, function (b) {
      var on = b.dataset.id === state.skill
      b.tabIndex = -1
      if (on) { b.setAttribute('aria-current', 'true'); current = b } else b.removeAttribute('aria-current')
    })
    if (buttons.length) (current || buttons[0]).tabIndex = 0
    if (current) current.scrollIntoView({ block: 'nearest' })
  }
  function arrows(container, e) {
    var buttons = Array.prototype.slice.call(container.querySelectorAll('button'))
    var at = buttons.indexOf(document.activeElement)
    var next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[e.key]
    if (at < 0 || next === undefined) return
    e.preventDefault()
    if (buttons[next]) buttons[next].focus()
  }

  /* ------------------------------------------------------------------ search */
  function more() {
    var next = matches.slice(shown, shown + PAGE)
    $('results-list').append.apply($('results-list'), next.map(function (s) {
      var b = el('button', { type: 'button' }, [
        el('span', { className: 'ws-result__top' }, [el('strong', { textContent: s.title }), typeTag(s), el('span', { className: 'skills-tag', textContent: label(s.category) }), scanTag(s)]),
        el('span', { className: 'ws-result__desc', textContent: s.description || 'No description provided.' }),
      ])
      b.onclick = function () { go(s.id) }
      return el('li', {}, [b])
    }))
    shown += next.length
    $('skills-more').hidden = shown >= matches.length
    $('skills-more').textContent = 'Load more (' + (matches.length - shown) + ' remaining)'
  }
  function noun(n) {
    var word = state.type ? TYPES[state.type].toLowerCase() : 'result'
    return n.toLocaleString() + ' ' + word + (n === 1 ? '' : 's')
  }
  function renderResults() {
    var active = !!(state.q.trim() || state.cat)
    $('view-search').classList.toggle('has-results', active)
    $('results').hidden = !active
    $('results-list').textContent = ''
    matches = active ? search(state.q, state.sort) : []
    shown = 0
    if (!active) return
    more()
    $('skills-empty').hidden = matches.length > 0
    $('skills-count').textContent = noun(matches.length) + (state.cat ? ' in ' + label(state.cat) : '')
  }
  function setCategory(cat) {
    state.cat = cat
    Array.prototype.forEach.call($('skills-cats').children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.cat === cat)) })
    closeSuggestions()
    renderSidebar()
    renderResults()
  }
  /* Category chips and counts follow the selected type. */
  function renderCategories() {
    var counts = {}
    var total = 0
    skills.forEach(function (s) {
      if (state.type && s.type !== state.type) return
      counts[s.category] = (counts[s.category] || 0) + 1
      total++
    })
    if (state.cat && !counts[state.cat]) state.cat = ''
    var cats = Object.keys(counts).sort(function (a, b) { return label(a).localeCompare(label(b)) })
    var all = 'All ' + (state.type ? TYPES[state.type] + 's' : 'Categories')
    $('skills-cats').textContent = ''
    ;[''].concat(cats).forEach(function (c) {
      var b = el('button', { type: 'button', className: 'skills-cat', textContent: c ? label(c) : all }, [el('span', { textContent: c ? counts[c] : total })])
      b.dataset.cat = c
      b.onclick = function () {
        searchScroll = 0
        setCategory(c)
        go(null)
        $('ws-scroll').scrollTop = 0
      }
      $('skills-cats').append(b)
    })
  }
  function setType(type) {
    state.type = type
    Array.prototype.forEach.call($('ws-types').children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.type === type)) })
    $('side-title').textContent = type ? TYPES[type] + 's' : 'All'
    searchScroll = 0
    renderCategories()
    setCategory(state.cat)
    // Keep the open item only if it belongs to the chosen type.
    if (state.skill && type && byId[state.skill].type !== type) go(null)
  }

  /* ------------------------------------------------------------------ routing */
  // The open skill lives in the URL hash, so the browser's Back button works.
  function go(id) {
    var url = location.pathname + location.search + (id ? '#skill=' + encodeURIComponent(id) : '')
    if (url !== location.pathname + location.search + location.hash) history.pushState(null, '', url)
    route()
  }
  function route() {
    closeSuggestions()
    var id = null
    try { id = decodeURIComponent((location.hash.match(/^#skill=(.+)$/) || [])[1] || '') } catch (e) {}
    var skill = byId[id]
    if (!state.skill) searchScroll = $('ws-scroll').scrollTop
    state.skill = skill ? skill.id : null
    $('view-search').hidden = !!skill
    $('view-detail').hidden = !skill
    markCurrent()
    if (mobile.matches) setSidebar(false)
    if (skill) {
      showSkill(skill)
      $('ws-scroll').scrollTop = 0
    } else $('ws-scroll').scrollTop = searchScroll
  }

  /* ------------------------------------------------------------------ detail */
  function showFile(file, box, type) {
    box.textContent = ''
    var text = file.text
    // The licence notice stays in the download; it only gets in the way here.
    if (type === 'agents' && typeof text === 'string') text = text.replace(/^---\r?\n(?:#.*\r?\n)+/, '---\n')
    if (typeof file.text !== 'string') box.append(el('p', { textContent: 'Binary file. It is included in the download.' }))
    else if (/\.(md|markdown)$/i.test(file.path)) box.innerHTML = markdown(text)
    else box.append(el('pre', {}, [el('code', { textContent: text })]))
  }
  function showContent(skill, box, button) {
    button.disabled = true
    box.hidden = false
    box.textContent = 'Loading content…'
    load(skill).then(function (b) {
      if (state.skill !== skill.id) return
      var files = el('div', { className: 'ws-files' })
      var content = el('div', { className: 'skills-md' })
      if (b.files.length > 1) b.files.forEach(function (f, n) {
        var chip = el('button', { type: 'button', className: 'skills-cat', textContent: f.path })
        chip.setAttribute('aria-pressed', String(n === 0))
        chip.onclick = function () {
          Array.prototype.forEach.call(files.children, function (c) { c.setAttribute('aria-pressed', String(c === chip)) })
          showFile(f, content, skill.type)
        }
        files.append(chip)
      })
      showFile(b.files[0], content, skill.type)
      box.textContent = ''
      box.append(files, content)
      button.hidden = true
    }).catch(function () {
      box.textContent = 'The content could not be loaded. Try again, or use the original source.'
      button.disabled = false
    })
  }
  function installBox(item) {
    var copy = el('button', { type: 'button', className: 'skills-btn', textContent: 'Copy' })
    copy.onclick = function () {
      Promise.resolve().then(function () { return navigator.clipboard.writeText(item.installCommand) })
        .then(function () { toast('Install command copied') })
        .catch(function () { toast('Copy failed. Select the command and copy it by hand.') })
    }
    return el('div', { className: 'ws-install' }, [
      el('p', { textContent: 'Install command from the catalogue. It runs third-party code on your machine, so review the content first.' }),
      el('div', {}, [el('code', { textContent: item.installCommand }), copy]),
    ])
  }
  /* Many agent descriptions carry long worked examples: show the summary first. */
  function description(item) {
    var full = String(item.description || 'No description provided.').replace(/\\n/g, '\n').trim()
    var summary = full.split(/\s*(?:Specifically:\s*)?<example>/)[0].trim()
    if (!summary || summary === full) return el('p', { className: 'ws-desc', textContent: full })
    return el('div', { className: 'ws-desc' }, [
      el('p', { textContent: summary }),
      el('details', {}, [el('summary', { textContent: 'Full description with examples' }), el('p', { textContent: full })]),
    ])
  }
  function showSkill(skill) {
    var view = $('view-detail')
    var kind = TYPES[skill.type]
    view.textContent = ''
    var back = el('button', { type: 'button', className: 'skills-btn', textContent: '← Back to search' })
    back.onclick = function () { go(null) }
    var title = el('h1', { textContent: skill.title, tabIndex: -1 })
    var facts = el('dl', { className: 'skills-facts' })
    function fact(name, value) { if (value) facts.append(el('dt', { textContent: name }), el('dd', {}, [value])) }
    var scan = skill.securityScan
    fact('Type', kind)
    fact('ID', skill.id)
    fact('Author', skill.author || 'Not declared')
    fact('Licence', licenceText(skill))
    fact('Version', skill.version)
    fact('Popularity', countText(skill))
    fact('Keywords', (skill.keywords || []).join(', '))
    fact('Security scan', scan ? scan.severity + ' (score ' + scan.score + ', ' + scan.tool + ', ' + String(scan.scannedAt).slice(0, 10) + ')' : 'Not available')
    fact('Repository', external(skill.repoUrl, skill.repoUrl))
    fact('Original source', external(skill.sourceUrl, skill.sourceUrl))
    fact('Catalogue page', external(skill.pageUrl, 'View on aitmpl.com'))

    var content = el('div', { className: 'ws-content', hidden: true })
    var read = null
    if (skill.bundle) {
      read = el('button', { type: 'button', className: 'skills-btn', textContent: 'View ' + kind + ' Content' })
      read.onclick = function () { showContent(skill, content, read) }
    }
    view.append(back, title,
      el('div', { className: 'skills-tags' }, [typeTag(skill), el('span', { className: 'skills-tag skills-tag--cat', textContent: label(skill.category) }), scanTag(skill)]),
      description(skill))
    if (/^(high|critical)$/.test(riskClass(skill))) view.append(el('p', { className: 'skills-warn', textContent: 'The automated scan flagged this ' + kind.toLowerCase() + ' as ' + scan.severity + ' risk. Review every file before using it.' }))
    if (!skill.bundle) view.append(el('p', { className: 'skills-warn', textContent: ((skill.unavailable && skill.unavailable.reason) || 'This item is not stored here.') + ' Read and obtain it from the original source.' }))
    view.append(el('div', { className: 'skills-actions' }, [read, downloadButton(skill), external(skill.sourceUrl, 'View Original Source', 'skills-btn')]), facts)
    if (skill.installCommand) view.append(installBox(skill))
    if (skill.bundle) view.append(el('p', { className: 'ws-note', textContent: skill.type === 'agents'
      ? 'To install by hand, put the downloaded .md file in your coding tool’s agents folder (Claude Code: ~/.claude/agents/).'
      : 'To install by hand, unzip into your coding tool’s skills folder (Claude Code: ~/.claude/skills/). A single-file download goes in its own folder there, renamed to SKILL.md.' }))
    view.append(content)
    title.focus({ preventScroll: true })
  }

  /* ------------------------------------------------------------------- start */
  function readIndex(type) {
    return fetch(DATA + 'claude-' + type + '.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.json()
    }).then(function (data) {
      if (!data || !Array.isArray(data[type])) throw new Error('malformed catalogue')
      return data[type].filter(function (s) { return s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.category === 'string' })
        .map(function (s) { s.type = type; return s })
    }).catch(function () { return null })
  }

  function start(lists) {
    skills = [].concat(lists[0] || [], lists[1] || [])
    if (!skills.length) throw new Error('no catalogue')
    skills.forEach(function (s) {
      byId[s.id] = s
      s.title = window.displayName(s.name)
      s.names = (s.title + ' | ' + s.name.replace(/-/g, ' ')).toLowerCase()
      s.haystack = [s.names, s.name, s.description, s.category, label(s.category), TYPES[s.type], s.author, s.license, (s.keywords || []).join(' ')].join(' ').toLowerCase()
    })
    $('ws-sub').textContent = lists[0] && lists[1]
      ? 'Explore ' + lists[0].length.toLocaleString() + ' AI Coding Skills and ' + lists[1].length.toLocaleString() + ' Agents to find the right tools for your next task.'
      : 'Only the ' + (lists[0] ? 'Skills' : 'Agents') + ' catalogue could be loaded. Refresh the page to try again.'

    var options = [['az', 'Alphabetical A–Z'], ['za', 'Alphabetical Z–A']]
    if (skills.some(function (s) { return s.installs != null })) options.unshift(['popular', 'Most Popular'])
    else state.sort = 'az'
    options.forEach(function (o) { $('side-sort').append(el('option', { value: o[0], textContent: o[1] })) })
    $('side-sort').onchange = function (e) {
      state.sort = e.target.value
      renderSidebar()
      if (!state.skill) $('side-list').scrollTop = 0
      renderResults()
    }
    $('ws-types').onclick = function (e) {
      var b = e.target.closest('button')
      if (b) setType(b.dataset.type)
    }

    var box = $('skills-search')
    box.oninput = function () {
      openSuggestions()
      clearTimeout(timer)
      timer = setTimeout(flush, 120)
    }
    box.onfocus = box.onclick = openSuggestions
    box.onkeydown = searchKeys
    // Keep focus in the field while the panel is used.
    $('suggest').onmousedown = function (e) { e.preventDefault() }
    document.addEventListener('pointerdown', function (e) { if (!$('searchwrap').contains(e.target)) closeSuggestions() })
    box.onblur = function () { closeSuggestions() }
    $('results-list').onkeydown = function (e) { arrows($('results-list'), e) }
    $('skills-more').onclick = more
    $('skills-reset').onclick = function () {
      state.q = $('skills-search').value = ''
      state.side = $('side-filter').value = ''
      setCategory('')
    }

    $('side-filter').oninput = function (e) { state.side = e.target.value; renderSidebar() }
    $('side-list').onclick = function (e) {
      var b = e.target.closest('button')
      if (b) go(b.dataset.id)
    }
    $('side-list').onkeydown = function (e) { arrows($('side-list'), e) }
    $('side-home').onclick = function () { go(null); if (mobile.matches) setSidebar(false); $('skills-search').focus() }
    $('side-open').onclick = function () {
      var open = !$('ws').classList.contains('is-open')
      setSidebar(open)
      if (open && mobile.matches) $('side-close').focus()
    }
    function closeSidebar() { setSidebar(false); $('side-open').focus() }
    $('side-close').onclick = closeSidebar
    $('ws-scrim').onclick = closeSidebar
    mobile.addEventListener('change', function () { setSidebar(!mobile.matches) })
    $('cats-toggle').onclick = function () {
      var open = $('skills-cats').classList.toggle('is-expanded')
      $('cats-toggle').setAttribute('aria-expanded', String(open))
      $('cats-toggle').textContent = open ? 'Fewer' : 'All categories'
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && mobile.matches && $('ws').classList.contains('is-open')) closeSidebar()
      else if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
        e.preventDefault()
        go(null)
        $('skills-search').focus()
      }
    })
    window.addEventListener('popstate', route)

    renderCategories()
    setCategory('')
    route()
  }

  setSidebar(!mobile.matches)
  Promise.all([readIndex('skills'), readIndex('agents')]).then(start).catch(function () {
    $('ws-sub').textContent = 'The catalogue could not be loaded. Please refresh the page or try again later.'
  })
})()
