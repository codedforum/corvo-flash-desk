// Server-side Solana wallet provisioning for Telegram logins (custodial, opt-in).
import { generateKeyPairSync, randomBytes, createHash } from 'node:crypto'
import fs from 'node:fs'

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
export function b58(buf) {
  let n = BigInt('0x' + Buffer.from(buf).toString('hex'))
  let s = ''
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n }
  for (const b of buf) { if (b === 0) s = '1' + s; else break }
  return s
}

const STORE = process.env.WALLET_STORE || 'data/wallets.json'

export function provision() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)
  const address = b58(raw)
  const secret = privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
  let db = {}
  try { db = JSON.parse(fs.readFileSync(STORE, 'utf8')) } catch {}
  db[address] = { secret, createdAt: new Date().toISOString() }
  fs.mkdirSync(STORE.replace(/\/[^/]+$/, ''), { recursive: true })
  fs.writeFileSync(STORE, JSON.stringify(db, null, 1), { mode: 0o600 })
  try { fs.chmodSync(STORE, 0o600) } catch {}
  return { address }
}

export function list() {
  try { return Object.keys(JSON.parse(fs.readFileSync(STORE, 'utf8'))) } catch { return [] }
}
