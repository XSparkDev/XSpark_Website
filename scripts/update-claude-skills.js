#!/usr/bin/env node
/* Refresh the Claude Skills Library data used by /library/prompt-engineering.html.
 *
 *   node scripts/update-claude-skills.js            refresh
 *   node scripts/update-claude-skills.js --force    also accept a much smaller catalogue
 *
 * Needs Node 18+ and git. No npm dependencies, no keys. Commit the result.
 *
 * Source: the documented public catalogue API (https://www.aitmpl.com/developers/catalog-api)
 * and the git repositories it names. Writes:
 *   library/data/claude-skills.json            index the page loads
 *   library/data/skills/<category>/<name>.json one bundle per redistributable skill
 *
 * Skill files are stored inside JSON bundles on purpose: nothing from upstream is
 * ever served from our domain as a runnable .html/.svg/.js file.
 */
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')

const API = 'https://www.aitmpl.com/api/v1/catalog/skills.json'
const MAIN_REPO = 'davila7/claude-code-templates'
const SKILLS_DIR = 'cli-tool/components/skills'
const DATA = path.join(__dirname, '..', 'library', 'data')
const INDEX = path.join(DATA, 'claude-skills.json')
const BUNDLES = path.join(DATA, 'skills')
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

async function main() {
  const res = await fetch(API, { signal: AbortSignal.timeout(60000) })
  if (!res.ok) throw new Error(`catalogue request failed: HTTP ${res.status}`)
  const catalog = await res.json()
  if (!/^1\./.test(catalog.schemaVersion) || !Array.isArray(catalog.components) || !catalog.components.length)
    throw new Error('unexpected catalogue shape; nothing was changed')

  const previous = readJson(INDEX)
  const before = new Map((previous?.skills || []).map((s) => [s.id, s]))
  if (before.size && catalog.components.length < before.size * 0.8 && !process.argv.includes('--force'))
    throw new Error(`catalogue shrank from ${before.size} to ${catalog.components.length}; use --force if expected`)

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-skills-'))
  const staging = BUNDLES + '.new'
  fs.rmSync(staging, { recursive: true, force: true })
  fs.mkdirSync(staging, { recursive: true })

  try {
    console.log('Cloning the skill sources…')
    const repo = path.join(tmp, 'main')
    git(tmp, ['clone', '-q', '--depth', '1', '--filter=blob:none', '--sparse', `https://github.com/${MAIN_REPO}.git`, repo])
    git(repo, ['sparse-checkout', 'set', SKILLS_DIR])
    const repoLicence = fs.readFileSync(path.join(repo, 'LICENSE'), 'utf8')
    fs.writeFileSync(path.join(staging, 'LICENSE-claude-code-templates.txt'), repoLicence)

    const skills = []
    const seen = new Set()
    const failures = []
    let added = 0
    let updated = 0

    for (const c of catalog.components) {
      const parts = String(c.path || '').split('/')
      if (c.type !== 'skills' || !c.id || !c.name || parts.length < 2 || !parts.every((p) => SEGMENT.test(p))) {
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
        const rel = `${c.path}.json`
        const target = path.join(staging, rel)
        const existing = old && old.contentHash === c.contentHash ? readJson(path.join(BUNDLES, rel)) : null
        let bundle = existing && existing.format === BUNDLE_FORMAT ? existing : null
        if (!bundle) {
          let files
          if (c.source?.repo) files = readExternal(c.source, ['SKILL.md', ...(c.files || [])], tmp)
          else {
            const dir = path.join(repo, SKILLS_DIR, ...parts)
            if (!fs.existsSync(dir)) throw new Error('folder missing from the source repository')
            files = readLocal(dir)
          }
          if (!files.some((f) => f.path === 'SKILL.md')) throw new Error('no SKILL.md')
          if (files.reduce((n, f) => n + f.data.length, 0) > MAX_SKILL) throw new Error('skill is too large')
          const decision = licenceDecision(c, files, !!c.source?.repo)
          bundle = { format: BUNDLE_FORMAT, id: c.id, decision }
          if (decision.ok) {
            files.sort((a, b) => (a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path)))
            bundle.files = files.map(encode)
            // MIT requires the notice to travel with copies.
            if (decision.basis === 'repository')
              bundle.files.push({ path: 'LICENSE.claude-code-templates.txt', size: Buffer.byteLength(repoLicence), text: repoLicence })
          }
        }
        const d = bundle.decision
        entry.license = d.label
        if (d.ok) {
          fs.mkdirSync(path.dirname(target), { recursive: true })
          fs.writeFileSync(target, JSON.stringify(bundle))
          entry.licenseBasis = d.basis
          entry.bundle = `skills/${rel}`
          entry.fileCount = bundle.files.length
        } else {
          entry.unavailable = { type: 'licence', reason: d.reason }
        }
      } catch (error) {
        const message = String(error.message).split('\n')[0]
        entry.unavailable = { type: 'error', reason: 'The files could not be imported.' }
        failures.push({ id: c.id, error: message })
      }
      skills.push(entry)
    }

    const index = {
      source: API,
      repository: `https://github.com/${MAIN_REPO}`,
      catalogGeneratedAt: catalog.generatedAt,
      refreshedAt: new Date().toISOString(),
      skills,
    }
    fs.rmSync(BUNDLES, { recursive: true, force: true })
    fs.renameSync(staging, BUNDLES)
    fs.writeFileSync(INDEX + '.new', JSON.stringify(index, null, 1))
    fs.renameSync(INDEX + '.new', INDEX)

    const restricted = skills.filter((s) => s.unavailable?.type === 'licence')
    console.log(`Catalogue: ${skills.length} skills (${added} new, ${updated} updated, ${[...before.keys()].filter((id) => !seen.has(id)).length} removed)`)
    console.log(`Stored locally: ${skills.filter((s) => s.bundle).length}`)
    console.log(`Link only (licence): ${restricted.length}`)
    restricted.forEach((s) => console.log(`  - ${s.id}: ${s.license || 'no licence'}`))
    console.log(`Failed: ${failures.length}`)
    failures.forEach((f) => console.log(`  - ${f.id}: ${f.error}`))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
    fs.rmSync(staging, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error('Refresh failed:', error.message)
  process.exit(1)
})
