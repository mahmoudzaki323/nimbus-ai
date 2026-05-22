#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const trackedFiles = execFileSync('git', ['ls-files', '-z'], {
  encoding: 'utf8'
})
  .split('\0')
  .filter(Boolean)

const blockedTrackedFiles = [
  /(^|\/)\.env$/i,
  /(^|\/)\.env\.(?!example$)[^/]+$/i,
  /\.(pem|p12|pfx|key|crt|cer)$/i,
  /\.(db|sqlite|sqlite3)$/i
]

const sensitivePatterns = [
  { name: 'AWS access key', regex: /AKIA[0-9A-Z]{16}/g },
  { name: 'Google API key', regex: /AIza[0-9A-Za-z\-_]{35}/g },
  { name: 'GitHub token', regex: /(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g },
  { name: 'OpenAI key', regex: /sk-[A-Za-z0-9][A-Za-z0-9_-]{20,}/g },
  { name: 'xAI key', regex: /xai-[A-Za-z0-9]{20,}/g },
  { name: 'Sentry auth token', regex: /sntrys_[A-Za-z0-9_./=-]{20,}/g },
  { name: 'PostHog API key', regex: /phc_[A-Za-z0-9]{20,}/g },
  { name: 'Private key block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g }
]

const sensitiveAssignments = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_JWT_SECRET',
  'DATABASE_URL',
  'DIRECT_URL',
  'GROK_API_KEY',
  'GEMINI_API_KEY',
  'OPENAI_EMBEDDINGS_API_KEY',
  'SENTRY_DSN',
  'SENTRY_AUTH_TOKEN',
  'POSTHOG_API_KEY',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY'
]

const safeValuePatterns = [
  /^\s*$/,
  /^\[.*\]$/,
  /^\.\.\.$/,
  /^eyJ\.\.\.$/,
  /^placeholder[-_a-z0-9]*$/i,
  /^your[-_a-z0-9]*$/i,
  /^price_\.\.\.$/i,
  /^https:\/\/YOUR-/,
  /^https:\/\/your-dsn-here@o123\.ingest\.[a-z0-9.-]+\/456$/i,
  /^https:\/\/\[PROJECT-REF\]\.supabase\.co$/,
  /^postgresql:\/\/postgres\.\[PROJECT-REF\]:\[PASSWORD\]@aws-0-\[REGION\]\.pooler\.supabase\.com:\d+\/postgres(?:\?pgbouncer=true)?$/,
  /^nimbus-captures-\[YOUR-UNIQUE-ID\]$/,
  /^https:\/\/d\[XXXXX\]\.cloudfront\.net$/
]

function isSafePlaceholder(value) {
  return safeValuePatterns.some((pattern) => pattern.test(value))
}

function redact(match) {
  if (match.length <= 8) return '[redacted]'
  return `${match.slice(0, 4)}...[redacted]...${match.slice(-4)}`
}

const findings = []

for (const file of trackedFiles) {
  if (!existsSync(file)) continue

  for (const pattern of blockedTrackedFiles) {
    if (pattern.test(file)) {
      findings.push({ file, detail: 'tracked file should stay local-only' })
    }
  }

  const content = readFileSync(file, 'utf8')
  const lines = content.split('\n')

  for (const { name, regex } of sensitivePatterns) {
    regex.lastIndex = 0
    for (const match of content.matchAll(regex)) {
      const offset = match.index ?? 0
      const line = content.slice(0, offset).split('\n').length
      findings.push({
        file,
        line,
        detail: `${name}: ${redact(match[0])}`
      })
    }
  }

  lines.forEach((line, index) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return

    const assignment = trimmed.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)
    if (!assignment) return

    const [, key, rawValue] = assignment
    if (!sensitiveAssignments.includes(key)) return

    const value = rawValue.replace(/^['"]|['"]$/g, '').trim()
    if (isSafePlaceholder(value)) return

    findings.push({
      file,
      line: index + 1,
      detail: `${key} has a non-placeholder tracked value`
    })
  })
}

if (findings.length > 0) {
  console.error(
    'Public release audit failed. Remove or replace these tracked secrets before publishing:\n'
  )
  for (const finding of findings) {
    const location = finding.line ? `${finding.file}:${finding.line}` : finding.file
    console.error(`- ${location} ${finding.detail}`)
  }
  process.exit(1)
}

console.log(`Public release audit passed for ${trackedFiles.length} tracked files.`)
