// Simulated E87 badge for headless testing. Injected before the app loads.
// Mimics the real badge's GATT layout and upload state machine closely
// enough to exercise the whole client path: auth, setup phases, metadata,
// offset-driven windows ending with a commit chunk at offset 0, per-chunk
// CRC checks, FILE_COMPLETE path exchange and session close.
(() => {
  const S = (window.__badge = {
    received: null, meta: null, errors: [], chunkCrcFails: 0, pathResp: null,
    closeAcked: false, brightness: null, pickerCalls: 0, uploads: 0, connected: false,
  })
  const crc16 = (d) => { let c = 0; for (const b of d) { c ^= b << 8; for (let j = 0; j < 8; j++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff } return c }
  const frame = (flag, cmd, body) => { const o = new Uint8Array(8 + body.length); o.set([0xfe, 0xdc, 0xba, flag, cmd, body.length >> 8, body.length & 0xff]); o.set(body, 7); o[7 + body.length] = 0xef; return o }
  const qix = (flag, cmd, payload) => { const inner = [flag, cmd, payload.length & 0xff, payload.length >> 8, ...payload]; const chk = inner.reduce((a, b) => (a + b) & 0xff, 0); return Uint8Array.from([0x9e, chk, ...inner]) }

  class Char extends EventTarget {
    constructor(uuid, props, svc) { super(); this.uuid = uuid; this.properties = props; this.service = svc; this.value = null }
    async startNotifications() { return this }
    async stopNotifications() { return this }
    async readValue() { return new DataView(Uint8Array.of(87).buffer) }
    async writeValueWithoutResponse(v) { onWrite(this.uuid, new Uint8Array(v.buffer ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v)) }
    async writeValue(v) { return this.writeValueWithoutResponse(v) }
    emit(bytes) { setTimeout(() => { if (!S.connected) return; this.value = new DataView(Uint8Array.from(bytes).buffer); this.dispatchEvent(new Event('characteristicvaluechanged')) }, 3) }
  }
  const W = { writeWithoutResponse: true, write: true }, N = { notify: true }
  const ae01 = new Char('0000ae01-0000-1000-8000-00805f9b34fb', W)
  const ae02 = new Char('0000ae02-0000-1000-8000-00805f9b34fb', N)
  const fd01 = new Char('c2e6fd01-e966-1000-8000-bef9c223df6a', N)
  const fd02 = new Char('c2e6fd02-e966-1000-8000-bef9c223df6a', W)
  const fd03 = new Char('c2e6fd03-e966-1000-8000-bef9c223df6a', N)
  const fd05 = new Char('c2e6fd05-e966-1000-8000-bef9c223df6a', N)
  const svc = (uuid, chars) => ({ uuid, getCharacteristics: async () => chars, getIncludedServices: async () => [], getCharacteristic: async (u) => chars.find((c) => c.uuid.includes(String(u).toString(16))) })
  const services = [svc('0000ae00-0000-1000-8000-00805f9b34fb', [ae01, ae02]), svc('c2e6fd00-e966-1000-8000-bef9c223df6a', [fd01, fd02, fd03, fd05])]

  let authStage = 0, buf = null, meta = null, winStart = 0, winSize = 0, winGot = 0, nextOff = 0, committed = false, ackSeq = 0
  const CHUNK = 490, WIN = CHUNK * 8

  function requestWindow() {
    // Real badge: stream forward from chunk 1, then ask for offset 0 last (commit).
    if (nextOff >= meta.size) { if (!committed) { committed = true; winStart = 0; winSize = Math.min(CHUNK, meta.size) } else return finish() }
    else { winStart = nextOff; winSize = Math.min(WIN, meta.size - nextOff) }
    winGot = 0
    const b = [ackSeq++ & 0xff, 0, winSize >> 8, winSize & 0xff, winStart >>> 24, (winStart >> 16) & 0xff, (winStart >> 8) & 0xff, winStart & 0xff]
    ae02.emit(frame(0x80, 0x1d, b))
  }
  function finish() {
    const ok = crc16(buf) === meta.crc
    if (!ok) S.errors.push('whole-file CRC mismatch')
    S.received = buf; S.uploads++
    ae02.emit(frame(0xc0, 0x20, [0x42]))
  }
  function onWrite(uuid, d) {
    if (uuid === fd02.uuid) {
      if (d[0] === 0x9e && d[3] === 0x20 && d[6] === 0x16) { S.brightness = d[9]; fd01.emit(qix(0x01, 0x20, [0x00])) }
      return
    }
    // Raw auth messages (before FE framing)
    if (!(d[0] === 0xfe && d[1] === 0xdc && d[2] === 0xba)) {
      if (authStage === 0 && d.length === 17 && d[0] === 0) { authStage = 1; ae02.emit([0x01, ...crypto.getRandomValues(new Uint8Array(16))]) }
      else if (authStage === 1 && d[0] === 0x02) { authStage = 2; ae02.emit([0x00, ...crypto.getRandomValues(new Uint8Array(16))]) }
      else if (authStage === 2 && d.length === 17 && d[0] === 0x01) { authStage = 3; ae02.emit([0x02, 0x70, 0x61, 0x73, 0x73]) }
      else S.errors.push('unexpected raw write ' + Array.from(d.slice(0, 6)))
      return
    }
    if (authStage !== 3) S.errors.push('framed command before auth')
    const flag = d[3], cmd = d[4], len = (d[5] << 8) | d[6], body = d.slice(7, 7 + len)
    if (d[7 + len] !== 0xef) S.errors.push('bad trailer')
    if (flag === 0xc0 && [0x06, 0x03, 0x07, 0x21, 0x27].includes(cmd)) return ae02.emit(frame(0x00, cmd, [0x00, body[0]]))
    if (flag === 0xc0 && cmd === 0x1b) {
      const size = ((body[1] << 24) | (body[2] << 16) | (body[3] << 8) | body[4]) >>> 0
      meta = { size, crc: (body[5] << 8) | body[6], name: new TextDecoder().decode(body.slice(9, body.length - 1)) }
      S.meta = meta; buf = new Uint8Array(size); nextOff = CHUNK; committed = false
      if ((window.__badgeOpts || {}).refuse) return ae02.emit(frame(0x00, 0x1b, [0x01, body[0]]))
      if (size <= CHUNK) nextOff = size
      ae02.emit(frame(0x00, 0x1b, [0x00, body[0], CHUNK >> 8, CHUNK & 0xff]))
      return setTimeout(requestWindow, 20)
    }
    if (flag === 0x80 && cmd === 0x01) {
      const payload = body.slice(5)
      if (body[1] !== 0x1d) S.errors.push('data frame marker')
      if (crc16(payload) !== ((body[3] << 8) | body[4])) { S.chunkCrcFails++; return }
      buf.set(payload, winStart + winGot); winGot += payload.length
      if (winGot >= winSize) { if (winStart !== 0) nextOff = winStart + winSize; setTimeout(requestWindow, (window.__badgeOpts || {}).slow ? 400 : 5) }
      return
    }
    if (flag === 0x00 && cmd === 0x20) {
      const u16 = body.slice(2); let s = ''
      for (let i = 0; i + 1 < u16.length; i += 2) { const c = u16[i] | (u16[i + 1] << 8); if (!c) break; s += String.fromCharCode(c) }
      S.pathResp = s
      return ae02.emit(frame(0xc0, 0x1c, [0x43, 0x00]))
    }
    if (flag === 0x00 && cmd === 0x1c) { S.closeAcked = true; return }
    S.errors.push(`unhandled frame flag=${flag} cmd=${cmd}`)
  }

  const device = new EventTarget()
  device.name = 'E87'
  device.id = 'fake'
  device.gatt = {
    get connected() { return S.connected },
    async connect() { S.connected = true; authStage = 0; return device.gatt },
    disconnect() { if (!S.connected) return; S.connected = false; setTimeout(() => device.dispatchEvent(new Event('gattserverdisconnected')), 0) },
    async getPrimaryServices() { return services },
    async getPrimaryService(u) { if (u === 0x180f) throw new Error('no battery svc'); const s = services.find((x) => x.uuid.includes(String(typeof u === 'number' ? u.toString(16) : u))); if (!s) throw new Error('nf'); return s },
  }
  device.gatt.device = device
  const opts = () => window.__badgeOpts || {}
  if (!opts().noBluetooth) Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => {
    S.pickerCalls++
    if (opts().cancelPicker) throw new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError')
    return device } } })
})()
