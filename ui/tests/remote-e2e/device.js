/* Устройство для сквозного теста удалённого доступа (ci/remote-e2e.sh): тот же код, что в PWA,
 * но на Node с WebCrypto и встроенным WebSocket. Сканирование QR заменено ссылкой в аргументе.
 * Печатает по строке на шаг; оркестратор — Go-тест xsteer (hub/remote_e2e_test.go).
 *
 *   device.mjs request WS ССЫЛКА ИМЯ — путь 4–6 целиком;
 *   device.mjs try WS ССЫЛКА         — только заявка: печатает REJECTED, если её не приняли. */
import { bridge, connect, pair, parseCode } from '../../src/remote/client'
import { generateKey } from '../../src/remote/noise'
import { createInterface } from 'node:readline'

const [mode, host, url, name] = process.argv.slice(2)
const out = s => process.stdout.write(s + '\n')
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
const sent = []
let last = null
const ws = u => {
  const w = new WebSocket(u)
  const send = w.send.bind(w)
  w.send = b => { if (b[0] === 2) sent.push(b.slice()); send(b) }
  last = w
  return w
}
const closed = l => new Promise(r => { if (l.closed) r(l.reason); else l.onClose = r })

async function main() {
  const code = parseCode(url)
  if (!code) throw new Error('ссылка не разобрана')
  const key = await generateKey()
  if (mode === 'try') {
    try {
      await pair({ host, code, key, name: 'Чужой', ws, onSas: () => out('SAS-UNEXPECTED'), timeoutMs: 3000 })
      out('PAIRED-UNEXPECTED')
    } catch (e) { out('REJECTED ' + e.message) }
    return
  }
  const dev = await pair({ host, code, key, name, ws, onSas: (s, link) => {
    out('SAS ' + s)
    // До «Разрешить» устройство не может ничего: роутер отвечает отказом на любой вызов.
    link.call('steer-ui', 'state', {}, 5000).then(() => out('CALL-BEFORE-CONFIRM'), e => out('NOTPAIRED ' + e.code))
  } })
  out(`PAIRED ${dev.dev} ${dev.role}`)
  await lines.next()
  let link = await connect(dev, ws)
  out('HELLO ' + JSON.stringify(link.hello))
  const b = bridge(() => link, () => out('DENIED-SESSION'))
  out('STATE ' + JSON.stringify(await b.state()))
  for (const m of ['remote_status', 'apply', 'dns_log']) {
    try { await b[m]({}); out('ALLOWED ' + m) } catch (e) { out(`DENIED ${m} ${e.code}`) }
  }
  out('ACCESS ' + JSON.stringify(await b.write_access({ method: 'apply' })))
  // Повтор последнего кадра устройства: роутер отвергает и закрывает поток.
  last.send(sent[sent.length - 1])
  out('REPLAY ' + await closed(link))
  link = await connect(dev, ws)
  out('READY')
  await lines.next()
  out('REVOKED ' + await closed(link))
  try { await connect(dev, ws); out('CONNECTED-AFTER-REVOKE') } catch (e) { out('GONE ' + e.message) }
}
main().then(() => process.exit(0), e => { out('ERROR ' + e.message); process.exit(1) })
