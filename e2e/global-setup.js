import { chromium } from '@playwright/test'
import { login } from './helpers/login.js'

// Staging Aurora auto-pauses when idle (Devon keeps it on) and takes ~17s to
// resume, so the first lets-roll /api/v1/games after idle stalls past login()'s
// 15s settle wait. One warm sign-in here, with a long wait, resumes the DB before
// any test runs, so the per-test waits stay tight instead of being padded.
//
// phpv: then sweep what earlier runs left behind. fixtures.js deletes each test's
// rows at teardown, but a cancelled run (the staging-e2e concurrency group cancels
// in-flight runs) skips teardown, and rows from before tc0g never had one. Specs
// stamp their names with Date.now(), so a name carrying an epoch-ms stamp over an
// hour old is a leftover; a GM never names a room like that.
export default async function globalSetup(config) {
  const { baseURL } = config.projects[0].use
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    let token = null
    page.on('request', (r) => {
      if (!token && r.url().includes('/api/app/')) token = r.headers()['x-access-token'] || null
    })
    await login(page, baseURL, { settleTimeout: 60_000 })
    if (token) await sweep(page, baseURL, token)
  } finally {
    await browser.close()
  }
}

const STAMP = /\b(1[78]\d{11})\b/
const stale = (name) => {
  const m = STAMP.exec(name || '')
  return Boolean(m) && Date.now() - Number(m[1]) > 60 * 60 * 1000
}

async function sweep(page, baseURL, token) {
  const headers = { 'X-Access-Token': token }
  const get = async (path) => {
    const r = await page.request.get(`${baseURL}${path}`, { headers })
    return r.ok() ? r.json() : []
  }
  let removed = 0
  for (const m of await get('/api/app/modules')) {
    for (const kind of ['encounters', 'chapters']) {
      for (const row of await get(`/api/app/modules/${m.id}/${kind}`)) {
        if (!stale(row.name)) continue
        const r = await page.request.delete(`${baseURL}/api/app/modules/${m.id}/${kind}/${row.id}`, { headers }).catch(() => null)
        if (r?.ok()) removed++
      }
    }
  }
  console.log(`e2e sweep: removed ${removed} leftover rows`)
}
