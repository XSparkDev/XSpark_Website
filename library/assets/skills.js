/* X Spark Library — Claude Skills Library (prompt-engineering.html).
   Reads /library/data/claude-skills.json (built by scripts/update-claude-skills.js).
   Skill content is untrusted: it only reaches the DOM through textContent or
   through markdown(), which escapes everything before adding its own tags. */
;(function () {
  'use strict'

  var DATA = '/library/data/'
  var PAGE = 30
  var LABELS = { 'ai-research': 'AI Research', 'ai-maestro': 'AI Maestro', sap: 'SAP', git: 'Git', pocketbase: 'PocketBase', doordash: 'DoorDash', 'soft-eng-skills': 'Software Engineering', 'open-banking-io': 'Open Banking' }

  var skills = []
  var matches = []
  var shown = 0
  var state = { q: '', cat: '', sort: 'popular', side: '', skill: null }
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
    return LABELS[slug] || String(slug).split('-').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1) }).join(' ')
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
    if (/^(HIGH|CRITICAL)$/.test(severity || '') && !window.confirm('The catalogue’s automated scan rates "' + skill.name + '" as ' + severity + ' risk.\n\nRead its content before using it. Download anyway?')) return
    button.disabled = true
    load(skill).then(function (b) {
      var base = skill.name.replace(/[^A-Za-z0-9._-]+/g, '-')
      var single = b.files.length === 1
      var blob = single ? new Blob([bytes(b.files[0])], { type: 'text/markdown' }) : zip(base, b.files)
      var filename = single ? base + '-SKILL.md' : base + '.zip'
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
  function downloadButton(skill) {
    if (!skill.bundle) return null
    var button = el('button', { type: 'button', className: 'skills-btn skills-btn--main', textContent: 'Download Skill' })
    button.onclick = function () { download(skill, button) }
    return button
  }
  function matching(query) {
    var terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    return skills.filter(function (s) {
      return (!state.cat || s.category === state.cat) && terms.every(function (t) { return s.haystack.indexOf(t) !== -1 })
    })
  }
  var sorters = {
    popular: function (a, b) { return (b.installs || 0) - (a.installs || 0) || a.name.localeCompare(b.name) },
    az: function (a, b) { return a.name.localeCompare(b.name) },
    za: function (a, b) { return b.name.localeCompare(a.name) },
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
      return (!state.cat || s.category === state.cat) && (!needle || s.name.toLowerCase().indexOf(needle) !== -1 || s.name.toLowerCase().replace(/-/g, ' ').indexOf(needle) !== -1)
    })
    var nodes = list.map(function (s) {
      var b = el('button', { type: 'button', textContent: s.name, title: s.name + ' · ' + label(s.category), tabIndex: -1 })
      b.dataset.id = s.id
      return el('li', {}, [b])
    })
    $('side-list').textContent = ''
    $('side-list').append.apply($('side-list'), nodes.length ? nodes : [el('li', { className: 'ws-list__empty', textContent: 'No skill names match.' })])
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
        el('span', { className: 'ws-result__top' }, [el('strong', { textContent: s.name }), el('span', { className: 'skills-tag', textContent: label(s.category) }), scanTag(s)]),
        el('span', { className: 'ws-result__desc', textContent: s.description || 'No description provided.' }),
      ])
      b.onclick = function () { go(s.id) }
      return el('li', {}, [b])
    }))
    shown += next.length
    $('skills-more').hidden = shown >= matches.length
    $('skills-more').textContent = 'Load more (' + (matches.length - shown) + ' remaining)'
  }
  function renderResults() {
    var active = !!(state.q.trim() || state.cat)
    $('view-search').classList.toggle('has-results', active)
    $('results').hidden = !active
    $('results-list').textContent = ''
    matches = active ? matching(state.q).sort(sorters[state.sort]) : []
    // Name matches come first while searching.
    var q = state.q.toLowerCase().trim().replace(/\s+/g, '-')
    if (q) matches = matches.filter(function (s) { return s.name.indexOf(q) !== -1 }).concat(matches.filter(function (s) { return s.name.indexOf(q) === -1 }))
    shown = 0
    if (!active) return
    more()
    $('skills-empty').hidden = matches.length > 0
    $('skills-count').textContent = matches.length.toLocaleString() + (matches.length === 1 ? ' skill' : ' skills') + (state.cat ? ' in ' + label(state.cat) : '')
  }
  function setCategory(cat) {
    state.cat = cat
    Array.prototype.forEach.call($('skills-cats').children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.cat === cat)) })
    renderSidebar()
    renderResults()
  }

  /* ------------------------------------------------------------------ routing */
  // The open skill lives in the URL hash, so the browser's Back button works.
  function go(id) {
    var url = location.pathname + location.search + (id ? '#skill=' + encodeURIComponent(id) : '')
    if (url !== location.pathname + location.search + location.hash) history.pushState(null, '', url)
    route()
  }
  function route() {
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
  function showFile(file, box) {
    box.textContent = ''
    if (typeof file.text !== 'string') box.append(el('p', { textContent: 'Binary file. It is included in the download.' }))
    else if (/\.(md|markdown)$/i.test(file.path)) box.innerHTML = markdown(file.text)
    else box.append(el('pre', {}, [el('code', { textContent: file.text })]))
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
          showFile(f, content)
        }
        files.append(chip)
      })
      showFile(b.files[0], content)
      box.textContent = ''
      box.append(files, content)
      button.hidden = true
    }).catch(function () {
      box.textContent = 'The skill content could not be loaded. Try again, or use the original source.'
      button.disabled = false
    })
  }
  function showSkill(skill) {
    var view = $('view-detail')
    view.textContent = ''
    var back = el('button', { type: 'button', className: 'skills-btn', textContent: '← Back to search' })
    back.onclick = function () { go(null); $('skills-search').focus({ preventScroll: true }) }
    var title = el('h1', { textContent: skill.name, tabIndex: -1 })
    var facts = el('dl', { className: 'skills-facts' })
    function fact(name, value) { if (value) facts.append(el('dt', { textContent: name }), el('dd', {}, [value])) }
    var scan = skill.securityScan
    fact('Author', skill.author || 'Not declared')
    fact('Licence', licenceText(skill))
    fact('Version', skill.version)
    fact('Security scan', scan ? scan.severity + ' (score ' + scan.score + ', ' + scan.tool + ', ' + String(scan.scannedAt).slice(0, 10) + ')' : 'Not available')
    fact('Original source', external(skill.sourceUrl, skill.sourceUrl))
    fact('Catalogue page', external(skill.pageUrl, 'View on aitmpl.com'))

    var content = el('div', { className: 'ws-content', hidden: true })
    var read = null
    if (skill.bundle) {
      read = el('button', { type: 'button', className: 'skills-btn', textContent: 'View Skill Content' })
      read.onclick = function () { showContent(skill, content, read) }
    }
    view.append(back, title,
      el('div', { className: 'skills-tags' }, [el('span', { className: 'skills-tag skills-tag--cat', textContent: label(skill.category) }), scanTag(skill)]),
      el('p', { className: 'ws-desc', textContent: skill.description || 'No description provided.' }))
    if (/^(high|critical)$/.test(riskClass(skill))) view.append(el('p', { className: 'skills-warn', textContent: 'The automated scan flagged this skill as ' + scan.severity + ' risk. Review every file before using it.' }))
    if (!skill.bundle) view.append(el('p', { className: 'skills-warn', textContent: ((skill.unavailable && skill.unavailable.reason) || 'This skill is not stored here.') + ' Read and obtain it from the original source.' }))
    view.append(el('div', { className: 'skills-actions' }, [read, downloadButton(skill), external(skill.sourceUrl, 'View Original Source', 'skills-btn')]), facts)
    if (skill.bundle) view.append(el('p', { className: 'ws-note', textContent: 'To install, unzip into ~/.claude/skills/. A single-file download goes in its own folder there, renamed to SKILL.md.' }))
    view.append(content)
    title.focus({ preventScroll: true })
  }

  /* ------------------------------------------------------------------- start */
  function start(data) {
    if (!data || !Array.isArray(data.skills)) throw new Error('malformed catalogue')
    skills = data.skills.filter(function (s) { return s && typeof s.name === 'string' && typeof s.category === 'string' })
    skills.sort(sorters.az)
    var counts = {}
    skills.forEach(function (s) {
      byId[s.id] = s
      counts[s.category] = (counts[s.category] || 0) + 1
      s.haystack = [s.name, s.name.replace(/-/g, ' '), s.description, s.category, label(s.category), s.author, s.license, (s.keywords || []).join(' ')].join(' ').toLowerCase()
    })
    var cats = Object.keys(counts).sort(function (a, b) { return label(a).localeCompare(label(b)) })
    $('ws-sub').textContent = 'Explore ' + skills.length.toLocaleString() + ' reusable Claude Skills to find the right tools for your next task.'

    ;[''].concat(cats).forEach(function (c) {
      var b = el('button', { type: 'button', className: 'skills-cat', textContent: c ? label(c) : 'All Skills' }, [el('span', { textContent: c ? counts[c] : skills.length })])
      b.dataset.cat = c
      b.onclick = function () {
        searchScroll = 0
        setCategory(c)
        go(null)
        $('ws-scroll').scrollTop = 0
      }
      $('skills-cats').append(b)
    })

    var options = [['az', 'A–Z'], ['za', 'Z–A']]
    if (skills.some(function (s) { return s.installs != null })) options.unshift(['popular', 'Most Popular'])
    else state.sort = 'az'
    options.forEach(function (o) { $('skills-sort').append(el('option', { value: o[0], textContent: o[1] })) })

    var timer
    $('skills-search').oninput = function (e) {
      clearTimeout(timer)
      timer = setTimeout(function () { state.q = e.target.value; renderResults() }, 120)
    }
    $('skills-search').onkeydown = function (e) {
      var first = $('results-list').querySelector('button')
      if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus() }
    }
    $('results-list').onkeydown = function (e) { arrows($('results-list'), e) }
    $('skills-sort').onchange = function (e) { state.sort = e.target.value; renderResults() }
    $('skills-more').onclick = more
    $('skills-reset').onclick = function () {
      state.q = $('skills-search').value = ''
      state.side = $('side-filter').value = ''
      setCategory('')
      $('skills-search').focus()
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

    setCategory('')
    route()
  }

  setSidebar(!mobile.matches)
  fetch(DATA + 'claude-skills.json', { cache: 'no-cache' }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return r.json()
  }).then(start).catch(function () {
    $('ws-sub').textContent = 'The skills catalogue could not be loaded. Please refresh the page or try again later.'
  })
})()
