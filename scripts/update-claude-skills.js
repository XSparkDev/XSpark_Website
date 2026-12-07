#!/usr/bin/env node
/* Refresh the Claude Skills and Agents data used by /library/prompt-engineering.html.
 *
 *   node scripts/update-claude-skills.js            refresh both catalogues
 *   node scripts/update-claude-skills.js --only=agents   (or --only=skills)
 *   node scripts/update-claude-skills.js --force    also accept a much smaller catalogue
 *
 * Needs Node 18+ and git. No npm dependencies, no keys. Commit the result.
 *
 * Source: the documented public catalogue API (https://www.aitmpl.com/developers/catalog-api)
 * and the git repositories it names. Writes:
 *   library/data/claude-skills.json, claude-agents.json     indexes the page loads
 *   library/data/{skills,agents}/<category>/<name>.json     one bundle per redistributable item
 *
 * Component files are stored inside JSON bundles on purpose: nothing from upstream is
 * ever served from our domain as a runnable .html/.svg/.js file.
 */
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')

const API = 'https://www.aitmpl.com/api/v1/catalog/'
const MAIN_REPO = 'davila7/claude-code-templates'
const COMPONENTS = 'cli-tool/components'
const TYPES = ['skills', 'agents']
const DATA = path.join(__dirname, '..', 'library', 'data')
const indexFile = (type) => path.join(DATA, `claude-${type}.json`)
const BUNDLE_FORMAT = 1 // bump to force every bundle to be rebuilt
// Skills in the main repository that declare no licence of their own are
// redistributed under that repository's MIT licence. Set false to link only.
const REPO_LICENCE_COVERS_UNDECLARED = true
const MAX_FILE = 8 * 1024 * 1024
const MAX_SKILL = 25 * 1024 * 1024

const SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9._-]+$/
const PERMISSIVE_ID = /^(MIT|Apache-2\.0|ISC|BSD-[23]-Clause|CC-BY-4\.0|CC0-1\.0)$/i
const LICENCE_FILE = /^(licen[cs]e|copying)([._-][^/]*)?$/i

const git = (cwd, args, input) =>
  execFileSync('git', args, {
    cwd,
    input,
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })

function licenceFromText(text) {
  const t = text.replace(/\s+/g, ' ')
  if (/non-?commercial|no ?derivatives/i.test(t.slice(0, 600))) return null
  if (/Permission is hereby granted, free of charge/i.test(t)) return 'MIT'
  if (/Apache License,? Version 2\.0/i.test(t)) return 'Apache-2.0'
  if (/Permission to use, copy, modify, and(\/or)? distribute/i.test(t)) return 'ISC'
  if (/Redistribution and use in source and binary forms/i.test(t)) return 'BSD'
  if (/Creative Commons Attribution 4\.0/i.test(t)) return 'CC-BY-4.0'
  return null
}

/* Decide whether we may host a copy. Anything unclear means "link only". */
function licenceDecision(entry, files, external) {
  const declared = (entry.license || '').trim()
  const own = files.filter((f) => LICENCE_FILE.test(f.path))
  const fromFiles = own.map((f) => licenceFromText(f.data.toString('utf8')))
  if (fromFiles.includes(null))
    return { ok: false, label: declared || 'Restricted', reason: 'Its licence file does not clearly permit redistribution.' }
  if (declared && !PERMISSIVE_ID.test(declared) && !fromFiles.length)
    return { ok: false, label: declared, reason: 'The declared licence could not be confirmed as permitting redistribution.' }
  if (fromFiles.length) return { ok: true, label: PERMISSIVE_ID.test(declared) ? declared : fromFiles[0], basis: 'skill' }
  if (declared) return { ok: true, label: declared, basis: 'skill' }
  if (!external && REPO_LICENCE_COVERS_UNDECLARED) return { ok: true, label: null, basis: 'repository' }
  return { ok: false, label: null, reason: 'No licence was found.' }
}

function readLocal(dir) {
  const out = []
  const walk = (rel) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${d.name}` : d.name
      if (d.isDirectory()) walk(p)
      else if (d.isFile()) {
        // symlinks are skipped
        const st = fs.statSync(path.join(dir, p))
        if (st.size > MAX_FILE) throw new Error(`${p} is larger than ${MAX_FILE} bytes`)
        out.push({ path: p, data: fs.readFileSync(path.join(dir, p)), exec: !!(st.mode & 0o111) })
      }
    }
  }
  walk('')
  return out
}

/* Skills maintained elsewhere are read from their pinned commit without a checkout. */
function readExternal(source, wanted, tmp) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(source.repo) || !/^[0-9a-f]{40}$/.test(source.commit))
    throw new Error('unexpected source reference')
  const dir = path.join(tmp, source.repo.replace('/', '__') + '@' + source.commit.slice(0, 12))
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir)
    git(dir, ['init', '-q', '--bare'])
    git(dir, ['fetch', '-q', '--depth', '1', `https://github.com/${source.repo}.git`, source.commit])
  }
  const tree = git(dir, ['ls-tree', '-r', '-z', '-l', source.commit]).toString('utf8').split('\0').filter(Boolean)
  const all = new Map()
  for (const line of tree) {
    const m = line.match(/^(\d+) blob ([0-9a-f]+)\s+(\d+)\t([\s\S]+)$/)
    if (m && (m[1] === '100644' || m[1] === '100755')) all.set(m[4], { sha: m[2], size: +m[3], exec: m[1] === '100755' })
  }
  const base = (source.path || '').replace(/^\.?\/*|\/+$/g, '')
  return wanted.map((rel) => {
    let f = all.get(base ? `${base}/${rel}` : rel)
    if (!f && (LICENCE_FILE.test(rel) || /^notice(\.[a-z]+)?$/i.test(rel))) f = all.get(rel) // kept at the repository root
    if (!f) throw new Error(`${rel} not found in ${source.repo}`)
    if (f.size > MAX_FILE) throw new Error(`${rel} is larger than ${MAX_FILE} bytes`)
    return { path: rel, data: git(dir, ['cat-file', 'blob', f.sha]), exec: f.exec }
  })
}

function encode(file) {
  const text = file.data.toString('utf8')
  const isText = !file.data.includes(0) && Buffer.from(text, 'utf8').equals(file.data)
  const out = { path: file.path, size: file.data.length }
  if (file.exec) out.exec = true
  if (isText) out.text = text
  else out.base64 = file.data.toString('base64')
  return out
}

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

async function fetchCatalog(type) {
  const res = await fetch(`${API}${type}.json`, { signal: AbortSignal.timeout(60000) })
  if (!res.ok) throw new Error(`${type} catalogue request failed: HTTP ${res.status}`)
  const catalog = await res.json()
  if (!/^1\./.test(catalog.schemaVersion) || !Array.isArray(catalog.components) || !catalog.components.length)
    throw new Error(`unexpected ${type} catalogue shape; nothing was changed`)
  const before = readJson(indexFile(type))?.[type]?.length || 0
  if (catalog.components.length < before * 0.8 && !process.argv.includes('--force'))
    throw new Error(`${type} catalogue shrank from ${before} to ${catalog.components.length}; use --force if expected`)
  return catalog
}

/* An agent is a single Markdown file. Its MIT notice travels inside the
 * frontmatter as comments, so a copy keeps it without changing the prompt. */
function withNotice(file, licence) {
  const text = file.data.toString('utf8')
  const lines = licence.trim().split('\n')
  const data = /^---\r?\n/.test(text)
    ? text.replace(/^---\r?\n/, (open) => open + lines.map((l) => `# ${l}`.trimEnd()).join('\n') + '\n')
    : `${text}\n<!--\n${lines.join('\n')}\n-->\n`
  return { ...file, data: Buffer.from(data) }
}

function refresh(type, catalog, repo, repoLicence, tmp) {
  const isSkill = type === 'skills'
  const index = indexFile(type)
  const bundles = path.join(DATA, type)
  const before = new Map((readJson(index)?.[type] || []).map((s) => [s.id, s]))
  const staging = bundles + '.new'
  fs.rmSync(staging, { recursive: true, force: true })
  fs.mkdirSync(staging, { recursive: true })

  try {
    fs.writeFileSync(path.join(staging, 'LICENSE-claude-code-templates.txt'), repoLicence)
    const items = []
    const seen = new Set()
    const failures = []
    let added = 0
    let updated = 0

    for (const c of catalog.components) {
      const parts = String(c.path || '').split('/')
      if (c.type !== type || !c.id || !c.name || parts.length < 2 || !parts.every((p) => SEGMENT.test(p))) {
        failures.push({ id: c.id || '(no id)', error: 'invalid record, skipped' })
        continue
      }
      if (seen.has(c.id)) continue
      seen.add(c.id)
      const old = before.get(c.id)
      if (!old) added++
      else if (old.contentHash !== c.contentHash) updated++

      const scan = c.scan ? { severity: c.scan.severity, score: c.scan.score, tool: c.scan.tool, scannedAt: c.scan.scannedAt } : null
      const entry = {
        id: c.id,
        name: c.name,
        description: c.description || '',
        category: c.category,
        author: c.author || null,
        license: c.license || null,
        licenseBasis: null,
        version: c.version || null,
        keywords: c.keywords || [],
        installs: Number.isFinite(c.downloads) ? c.downloads : null,
        repoUrl: c.repo || null,
        contentUrl: c.urls?.content || null,
        installCommand: c.install?.command || null,
        installArgs: c.install?.args || null,
        sourceUrl: c.source?.repo
          ? `https://github.com/${c.source.repo}/tree/${c.source.commit}/${c.source.path || ''}`
          : c.urls?.source || null,
        pageUrl: c.urls?.page || null,
        securityScan: scan,
        contentHash: c.contentHash,
        bundle: null,
        fileCount: 0,
        unavailable: null,
      }

      try {
        const rel = `${c.path.replace(/\.md$/, '')}.json`
        const target = path.join(staging, rel)
        const existing = old && old.contentHash === c.contentHash ? readJson(path.join(bundles, rel)) : null
        let bundle = existing && existing.format === BUNDLE_FORMAT ? existing : null
        if (!bundle) {
          let files
          if (!isSkill) {
            if (c.source?.repo || c.files?.length) throw new Error('agent layout not supported yet')
            const file = path.join(repo, COMPONENTS, type, ...parts)
            if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) throw new Error('file missing from the source repository')
            if (fs.statSync(file).size > MAX_FILE) throw new Error('file is too large')
            files = [{ path: parts[parts.length - 1], data: fs.readFileSync(file) }]
          } else if (c.source?.repo) files = readExternal(c.source, ['SKILL.md', ...(c.files || [])], tmp)
          else {
            const dir = path.join(repo, COMPONENTS, type, ...parts)
            if (!fs.existsSync(dir)) throw new Error('folder missing from the source repository')
            files = readLocal(dir)
          }
          if (isSkill && !files.some((f) => f.path === 'SKILL.md')) throw new Error('no SKILL.md')
          if (files.reduce((n, f) => n + f.data.length, 0) > MAX_SKILL) throw new Error('component is too large')
          const decision = licenceDecision(c, files, !!c.source?.repo)
          bundle = { format: BUNDLE_FORMAT, id: c.id, decision }
          if (decision.ok) {
            files.sort((a, b) => (a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path)))
            if (!isSkill && decision.basis === 'repository') files = files.map((f) => withNotice(f, repoLicence))
            bundle.files = files.map(encode)
            // MIT requires the notice to travel with copies.
            if (isSkill && decision.basis === 'repository')
              bundle.files.push({ path: 'LICENSE.claude-code-templates.txt', size: Buffer.byteLength(repoLicence), text: repoLicence })
          }
        }
        const d = bundle.decision
        entry.license = d.label
        if (d.ok) {
          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.writeFileSync(target, JSON.stringify(bundle))
          entry.licenseBasis = d.basis
          entry.bundle = `${type}/${rel}`
          entry.fileCount = bundle.files.length
        } else {
          entry.unavailable = { type: 'licence', reason: d.reason }
        }
      } catch (error) {
        const message = String(error.message).split('\n')[0]
        entry.unavailable = { type: 'error', reason: 'The files could not be imported.' }
        failures.push({ id: c.id, error: message })
      }
      items.push(entry)
    }

    const output = {
      source: `${API}${type}.json`,
      repository: `https://github.com/${MAIN_REPO}`,
      catalogGeneratedAt: catalog.generatedAt,
      refreshedAt: new Date().toISOString(),
      [type]: items,
    }
    fs.rmSync(bundles, { recursive: true, force: true })
    fs.renameSync(staging, bundles)
    fs.writeFileSync(index + '.new', JSON.stringify(output, null, 1))
    fs.renameSync(index + '.new', index)

    const restricted = items.filter((s) => s.unavailable?.type === 'licence')
    console.log(`\n${type}: ${items.length} (${added} new, ${updated} updated, ${[...before.keys()].filter((id) => !seen.has(id)).length} removed)`)
    console.log(`Stored locally: ${items.filter((s) => s.bundle).length}`)
    console.log(`Link only (licence): ${restricted.length}`)
    restricted.forEach((s) => console.log(`  - ${s.id}: ${s.license || 'no licence'}`))
    console.log(`Failed: ${failures.length}`)
    failures.forEach((f) => console.log(`  - ${f.id}: ${f.error}`))
  } finally {
    fs.rmSync(staging, { recursive: true, force: true })
  }
}

async function main() {
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7)
  if (only && !TYPES.includes(only)) throw new Error(`--only must be one of: ${TYPES.join(', ')}`)
  const types = only ? [only] : TYPES
  const catalogs = []
  for (const type of types) catalogs.push(await fetchCatalog(type))

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-catalog-'))
  try {
    console.log('Cloning the component sources…')
    const repo = path.join(tmp, 'main')
    git(tmp, ['clone', '-q', '--depth', '1', '--filter=blob:none', '--sparse', `https://github.com/${MAIN_REPO}.git`, repo])
    git(repo, ['sparse-checkout', 'set', ...types.map((t) => `${COMPONENTS}/${t}`)])
    const repoLicence = fs.readFileSync(path.join(repo, 'LICENSE'), 'utf8')
    types.forEach((type, i) => refresh(type, catalogs[i], repo, repoLicence, tmp))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error('Refresh failed:', error.message)
  process.exit(1)
})
