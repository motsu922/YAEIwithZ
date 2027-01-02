// node dev/web-smoke.cjs http://127.0.0.1:8080/YAEIwithZ/ [--webkit]
'use strict'
const assert = require('node:assert/strict')
const { chromium, webkit } = require('playwright')

async function smoke() {
  const args = process.argv.slice(2)
  const url = new URL(args.find(a => !a.startsWith('--')))
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  assert(local ? /^https?:$/.test(url.protocol)
    : url.protocol === 'https:' && /\.(web\.app|github\.io)$/.test(url.hostname),
  'Expected a localhost, web.app or github.io URL')
  const touch = args.includes('--webkit')
  const browser = touch ? await webkit.launch()
    : await chromium.launch({channel: 'msedge', args: ['--enable-unsafe-swiftshader']})
  const errors = new Set(), loaded = new Set()
  try {
    const page = await browser.newPage({
      locale: 'ja-JP', isMobile: touch, hasTouch: touch, serviceWorkers: 'block',
      viewport: touch ? {width: 390, height: 844} : {width: 1280, height: 720}
    })
    await page.context().route('**/*', r => {
      if(r.request().url().endsWith('/documents:runQuery')&&r.request().postDataJSON().structuredQuery?.from[0]?.collectionId==='zDropins')
        return r.fulfill({json:[],headers:{'Access-Control-Allow-Origin':'*'}})
      return ['GET','HEAD'].includes(r.request().method()) ? r.continue() : r.abort()
    })
    const click = q => touch ? page.tap(q) : page.click(q)
    page.on('pageerror', e => errors.add(e.message))
    page.on('console', m => {
      if (m.type() === 'error' && !m.location().url?.endsWith('/favicon.ico')) errors.add(m.text().slice(0, 500))
    })
    page.on('requestfailed', r => errors.add(r.failure()?.errorText + ' ' + r.url()))
    page.on('response', r => {
      const file = new URL(r.url())
      if (file.protocol === 'data:' || file.pathname === '/favicon.ico') return
      if (r.status() >= 400) errors.add(r.status() + ' ' + r.url())
      if (!r.ok() || r.request().resourceType() === 'document') return
      if (/text\/html/i.test(r.headers()['content-type'])) errors.add('HTML returned as asset ' + r.url())
      loaded.add(file.origin + file.pathname)
    })
    const response = await page.goto(url.href, {waitUntil: 'load', timeout: 60000})
    assert(response?.ok(), 'HTTP ' + response?.status())
    assert.match(await page.title(), /YAEIwithZ/)
    await page.waitForSelector('#start:enabled')
    await page.evaluate(() => document.fonts.ready.then(() => true))
    const base = new URL('.', page.url()).href
    const resources = await page.locator('script[src],link[rel=stylesheet]').evaluateAll(
      els => els.map(el => el.src || el.href))
    for (const path of ['controls.js', 'style.css', 'assets/three.min.js', 'assets/round.ttf',
      ...['bark_brown_01', 'rock_face_03', 'forest_ground_04', 'aerial_grass_rock'].map(n => 'assets/' + n + '.jpg')]) {
      resources.push(base + path)
    }
    for (const name of resources) {
      const file = new URL(name)
      assert(name.startsWith(base), 'Asset outside deployment directory ' + name)
      assert(loaded.has(file.origin + file.pathname), 'Missing asset ' + name)
    }
    await click('#start')
    await click('body[data-mode=tutorial] #tutorial[data-topic=Move] #tutorialSkip')
    await page.waitForSelector('[data-mode=play] #hud')
    await page.waitForFunction(() => /^\d\d:\d\d$/.test(document.querySelector('#clock').textContent))
    assert.equal(await page.locator('#tools .holdLabel:visible').count(),4)
    assert.equal(await page.locator('#craftMenu,[data-recipe]').count(),0)
    const wood=await page.locator('#wood').textContent()
    await click('[data-act=trap]')
    assert(await page.locator('#building').isHidden(),'A short tap must cancel')
    assert.equal(await page.locator('#wood').textContent(),wood)
    await click('#pause')
    await page.waitForSelector('dialog[open]')
    assert(await page.locator('#error').isHidden())
    assert.equal(errors.size, 0, 'Web errors')
    console.log(touch ? 'WebKit' : 'Edge', base, loaded.size, 'assets OK. Title, tutorial skip, play, hold labels, tap cancellation and pause passed.')
  } finally {
    for (const message of errors) console.error(message)
    await browser.close()
  }
}
smoke().catch(e => { console.error(e); process.exitCode = 1 })
