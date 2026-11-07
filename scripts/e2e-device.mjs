import { execSync } from 'node:child_process'
const ADB = process.env.HOME + '/Android/Sdk/platform-tools/adb'
const DIR = (await import('node:os')).tmpdir() + '/'
const sh = (c) => execSync(`${ADB} ${c}`, { encoding: 'utf8' }).trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ws, seq = 0, pending = new Map(), results = [], fails = 0

async function connect() {
  ws?.close()
  for (let i = 0; i < 30; i++) {
    const pid = sh('shell pidof app.kaasu || true')
    if (pid) {
      try {
        sh(`forward tcp:9333 localabstract:webview_devtools_remote_${pid}`)
        const list = await (await fetch('http://127.0.0.1:9333/json')).json()
        if (list[0]) {
          ws = new WebSocket(list[0].webSocketDebuggerUrl)
          await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
          ws.onclose = () => { for (const r of pending.values()) r({ closed: true }); pending.clear() }
          ws.onmessage = (e) => { const m = JSON.parse(e.data); pending.get(m.id)?.(m); pending.delete(m.id) }
          return
        }
      } catch {}
    }
    await sleep(1000)
  }
  throw new Error('cannot connect to webview')
}
const ev = async (expr) => {
  const id = ++seq
  const p = new Promise((r) => pending.set(id, r))
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }))
  const m = await p
  if (m.closed) throw new Error('webview connection closed')
  if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description ?? 'eval failed')
  return m.result.result.value
}
const until = async (expr, what, ms = 15000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try { if (await ev(expr)) return } catch { try { await connect() } catch {} }
    await sleep(200)
  }
  throw new Error('timeout: ' + what + ' | screen: ' + (await ev('document.body.innerText.slice(0,200)').catch(() => '?')))
}
const finder = (t) => `[...document.querySelectorAll('button,label')].find(b=>{const x=b.innerText.trim().replace(/\\s+/g,' ');const l=b.getAttribute('aria-label');return x==${JSON.stringify(t)}||l==${JSON.stringify(t)}||x.startsWith(${JSON.stringify(t)})})`
const click = async (t) => { if (t.startsWith('Log ')) await sleep(450); await until(`!!${finder(t)}&&!${finder(t)}.disabled`, 'button ' + t); await ev(`${finder(t)}.click()`); await sleep(150) }
const fill = async (sel, v) => {
  await until(`!!document.querySelector(${JSON.stringify(sel)})`, sel)
  await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new FocusEvent('focusout',{bubbles:true}))})()`)
  await sleep(100)
}
const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? null`)
const body = () => ev('document.body.innerText')
const shot = (n) => execSync(`${ADB} exec-out screencap -p > ${DIR}n-${n}.png`)
const check = (name, ok, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' :: ' + detail.replace(/\n/g,' | ') : ''}`); if (!ok) fails++ }
const tapNative = async (label) => {
  for (let i = 0; i < 15; i++) {
    sh('shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true')
    const xml = sh('shell cat /sdcard/ui.xml')
    const m = [...xml.matchAll(/<node [^>]*>/g)].map((x) => x[0]).find((n) => new RegExp(`text="${label}"`, 'i').test(n))
    const b = m?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
    if (b) { sh(`shell input tap ${(+b[1] + +b[3]) >> 1} ${(+b[2] + +b[4]) >> 1}`); return true }
    await sleep(700)
  }
  return false
}
const relaunch = async () => {
  sh('shell am force-stop app.kaasu'); await sleep(500)
  sh('shell monkey -p app.kaasu -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1'); await sleep(3000)
  await connect()
}
const waitInbox = async (needle) => {
  for (let i = 0; i < 40; i++) { if (sh('shell content query --uri content://sms/inbox --projection body').includes(needle)) return; await sleep(500) }
  throw new Error('SMS never reached inbox: ' + needle)
}
const sms = (from, body) => execSync(`${ADB} emu sms send ${from} ${JSON.stringify(body)}`)

try {
  sh('shell pm clear app.kaasu')
  try { sh('shell content delete --uri content://sms') } catch {}
  await sleep(500)
  sms('VMHDFCBK', 'Rs.50.00 debited from a/c XX4821 to raju.teastall@okaxis. UPI Ref 631188200451.')
  await sleep(1200)
  sms('JDICICIB', 'Rs 649 spent on card XX9012 at NETFLIX. Ref 912200112233.')
  sms('VMHDFCBK', '123456 is your OTP for a payment of Rs.2000.')
  sms('9876543210', 'I paid Rs 500 to him')
  await waitInbox('I paid Rs 500')
  sh('shell settings put system time_12_24 24 || true')
  await relaunch()
  await until(`document.body.innerText.includes('Catch every payment')`, 'onboarding')
  await click('Allow SMS access')
  check('real SMS permission dialog tapped', await tapNative('Allow'))
  check('notification permission dialog tapped', await tapNative('Allow'))
  await until(`document.body.innerText.includes('1 of 2')`, 'review opens from real inbox', 20000)
  let t = await body()
  check('real inbox read: 2 payments, OTP and personal skipped', t.includes('1 of 2'), t.slice(0, 120))
  shot('review')
  t = await body()
  check('oldest message first', t.includes('₹50') && t.includes('Raju Teastall'), t.slice(0, 200))
  await click('Food & tea'); await click('Always use this'); await click('Log ₹50')
  await until(`document.body.innerText.includes('₹649')`, 'second card')
  await click('Shopping'); await click('Log ₹649')
  await until(`!!document.querySelector('.hero')`, 'back home')
  t = await body()
  check('spent reflects both', t.includes('₹699') && !t.includes('to explain'), t.slice(0, 200))

  await relaunch()
  await until(`!!document.querySelector('.hero')`, 'home after restart')
  t = await body()
  check('SQLite persisted across force-stop', t.includes('₹699') && t.includes('Raju Teastall'), t.slice(0, 200))
  check('logged messages not requeued', !t.includes('to explain'))

  sh('shell input keyevent 3'); await sleep(800)
  sms('VMHDFCBK', 'Rs.20.00 debited from a/c XX4821 to raju.teastall@okaxis. UPI Ref 631188200999.')
  sms('VMHDFCBK', 'Sent Rs.20 to raju.teastall@okaxis. UPI Ref No 631188200999.')
  await waitInbox('Sent Rs.20')
  sh('shell monkey -p app.kaasu -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1')
  await until(`document.body.innerText.includes('What was this for?')`, 'auto review on reopen', 15000)
  t = await body()
  check('reopen asks about missed payment', t.includes('₹20'), t.slice(0, 200))
  check('saved rule suggested', t.includes('from your saved rule'))
  check('duplicate collapsed to one', t.includes('1 of 1'))
  await click('Log ₹20')
  await until(`!!document.querySelector('.hero')`, 'home')

  sh('shell input keyevent 3'); await sleep(500)
  sms('AXSBIINB', 'INR 3,000.00 credited to A/c XX4821 from ARUN KUMAR. UPI Ref 631188200555.')
  await waitInbox('631188200555')
  sh('shell monkey -p app.kaasu -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1')
  await until(`document.body.innerText.includes('₹3,000')`, 'credit card')
  await click('Close'); await until(`!!document.querySelector('.hero')`, 'home')

  await click('Debts')
  await click('Add')
  await fill('#dperson', 'Arun Kumar'); await fill('#damt', '2000'); await fill('#dnote', 'Bike repair')
  await click('Save debt')
  await until(`document.body.innerText.includes('Friends owe you')`, 'debts')
  await click('AK')
  await until(`document.body.innerText.includes('Time to ask')||document.body.innerText.includes('Next reminder')`, 'debt detail')
  shot('debt')
  await click('1 week')
  await until(`document.body.innerText.includes('You asked')`, 'asked')
  check('asked logged', true)
  sh('shell input keyevent 4'); await sleep(500)
  check('Android back goes to previous screen', (await body()).includes('Friends owe you'))
  await click('Home'); await sleep(300)
  await click('1 payment')
  await until(`document.body.innerText.includes('Debt repaid')`, 'repaid suggested')
  t = await text('.seg .on')
  check('credit from debtor suggests repaid', t === 'Debt repaid', t)
  await click('Log ₹3,000')
  await until(`!!document.querySelector('.hero')`, 'home')
  t = await body()
  check('excess counts as income, debt not', t.includes('₹1,000'), t.slice(0, 160))

  await click('Subs'); await click('Add')
  await fill('#sname', 'Gym'); await fill('#samt', '1500'); await fill('#snext', '2030-01-31')
  await click('Save subscription')
  await until(`document.body.innerText.includes('Costs you each month')`, 'subs'); shot('subs')
  const dump = sh('shell dumpsys alarm')
  await sleep(1000)
  const alarms = (sh('shell dumpsys alarm').match(/app\.kaasu/g) ?? []).length
  check('reminders scheduled with Android', alarms > 0, `${alarms} refs`)

  await click('Insights'); await sleep(300); shot('insights')
  await click('Home'); await click('Settings')
  await until(`document.body.innerText.includes('Monthly budgets')`, 'settings'); shot('settings')
  await click('Export')
  await fill('#pw', 'correct horse'); await fill('#pw2', 'correct horse')
  await click('Create backup')
  await sleep(4000); shot('share')
  const ui = (sh('shell "uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml"'))
  check('Android share sheet opens with backup', /resolver|chooser|Share|kaasu-backup/i.test(ui))
  sh('shell input keyevent 4'); await sleep(1500)
  await connect()
  t = await body()
  check('cancelled share is not recorded as backup', t.includes('Create backup') || t.includes('No backup yet'), t.slice(0, 160))

  // Restore a real backup through Android's own file picker.
  const { webcrypto: wc } = await import('node:crypto')
  const salt = wc.getRandomValues(new Uint8Array(16)), iv = wc.getRandomValues(new Uint8Array(12))
  const key = await wc.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, await wc.subtle.importKey('raw', new TextEncoder().encode('pick-me-pass'), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
  const payload = { txns: [{ id: 'imported-1', type: 'out', amount: 4200, categoryId: 'food', payee: 'Imported Cafe', note: '', date: '2026-11-01', source: 'manual' }], subs: [], debts: [], messages: [], categories: [], rules: {} }
  const cipher = await wc.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload)))
  const b = (x) => Buffer.from(x).toString('base64')
  const { writeFileSync } = await import('node:fs')
  writeFileSync(DIR + 'pick.kaasu', JSON.stringify({ app: 'kaasu', v: 1, created: '2026-11-07', iter: 100000, salt: b(salt), iv: b(iv), data: b(cipher) }))
  sh(`push ${DIR}pick.kaasu /sdcard/Download/pick.kaasu`)
  sh('shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/pick.kaasu >/dev/null || true')
  await relaunch()
  await until(`!!document.querySelector('.hero')`, 'home')
  await click('Settings'); await click('Import')
  await until(`!!document.querySelector('#bfile')`, 'import')
  const rect = await ev(`(()=>{const r=document.querySelector('#bfile').getBoundingClientRect();return {x:(r.left+r.width/2)*devicePixelRatio,y:(r.top+r.height/2)*devicePixelRatio}})()`)
    sh(`shell input tap ${Math.round(rect.x)} ${Math.round(rect.y + 128)}`)
  await sleep(2500); shot('picker')
  let picked = await tapNative('pick.kaasu')
  if (!picked) { await tapNative('Downloads'); await sleep(1000); picked = await tapNative('pick.kaasu') }
  check('Android file picker selects the backup', picked)
  await sleep(1500); await connect()
  await until(`document.body.innerText.includes('Selected pick.kaasu')`, 'file read in app')
  await fill('#rpw', 'pick-me-pass'); await click('Open backup')
  await click('Merge into this phone')
  await until(`!!document.querySelector('.hero')`, 'home after merge')
  await click('Activity'); await sleep(300)
  check('imported entry visible', (await body()).includes('Imported Cafe'))
  await relaunch(); await until(`!!document.querySelector('.hero')`, 'home')
  await click('Activity'); await sleep(300)
  check('imported entry persisted', (await body()).includes('Imported Cafe'))

  sh('shell svc wifi disable'); sh('shell svc data disable')
  await relaunch()
  await until(`!!document.querySelector('.hero')`, 'home airplane')
  check('works with networks off', true)
  check('bundled font loaded offline', await ev(`document.fonts.check('16px "Manrope Variable"','Kaasu')`))
  sh('shell svc wifi enable'); sh('shell svc data enable')
  const crash = sh('logcat -d -b crash').includes('app.kaasu')
  check('no native crash', !crash)
} catch (e) {
  check('RUN ABORTED', false, e.message)
  try { shot('fail') } catch {}
}
console.log(results.join('\n'))
console.log(`\n${results.length - fails} passed, ${fails} failed`)
ws?.close()
process.exit(fails ? 1 : 0)
