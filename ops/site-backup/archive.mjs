import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, hkdfSync, randomBytes, sign, verify } from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import { open, stat, writeFile } from "node:fs/promises"
import { Transform, Writable } from "node:stream"
import { pipeline } from "node:stream/promises"

const magic = Buffer.from("JOKIK-MUSIC-BACKUP-1\n")
const ivBytes = 16
const signatureBytes = 64
const prefixBytes = magic.length + ivBytes
const maxManifestBytes = 64 * 1024

export function archiveKeys(value) {
  const key = Buffer.from(value ?? "", "base64")
  if (key.length !== 32) throw new Error("Set SITE_BACKUP_KEY to a base64-encoded 32-byte recovery key.")
  const derive = purpose => Buffer.from(hkdfSync("sha256", key, "Jokik Music backup v1", purpose, 32))
  const privateKey = createPrivateKey({
    key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), derive("signature")]),
    format: "der", type: "pkcs8",
  })
  return { encryption: derive("encryption"), privateKey, publicKey: createPublicKey(privateKey) }
}

function digestStream(hash, onBytes = () => {}) {
  return new Transform({ transform(chunk, _encoding, callback) {
    hash.update(chunk)
    onBytes(chunk.length)
    callback(null, chunk)
  } })
}

// The signed envelope is magic + IV + encrypted manifest/parts + Ed25519 signature.
export async function writeArchive(path, manifest, parts, keys, onBytes) {
  const prefix = Buffer.concat([magic, randomBytes(ivBytes)])
  const cipher = createCipheriv("aes-256-ctr", keys.encryption, prefix.subarray(magic.length))
  const hash = createHash("sha256").update(prefix)
  const json = Buffer.from(JSON.stringify(manifest))
  if (json.length > maxManifestBytes) throw new Error("The backup contains too many volume entries.")
  const length = Buffer.alloc(4)
  length.writeUInt32BE(json.length)

  async function* contents() {
    yield length
    yield json
    for (const part of parts) yield* createReadStream(part)
  }

  await writeFile(path, prefix, { flag: "wx", mode: 0o600 })
  await pipeline(contents(), cipher, digestStream(hash, onBytes), createWriteStream(path, { flags: "r+", start: prefix.length }))
  const output = await open(path, "a")

  try {
    await output.write(sign(null, hash.digest(), keys.privateKey))
    await output.sync()
  } finally {
    await output.close()
  }
}

export async function readArchive(path, clearPath, keys, sizeLimit, onBytes) {
  const { size } = await stat(path)
  if (size <= prefixBytes + signatureBytes + 4 || size > sizeLimit) throw new Error("Invalid backup archive size.")
  const input = await open(path, "r")
  const prefix = Buffer.alloc(prefixBytes)
  const signature = Buffer.alloc(signatureBytes)

  try {
    await input.read(prefix, 0, prefix.length, 0)
    await input.read(signature, 0, signature.length, size - signature.length)
  } finally {
    await input.close()
  }

  if (!prefix.subarray(0, magic.length).equals(magic)) throw new Error("Choose a full-site .musicbackup archive.")
  const cipherBytes = () => createReadStream(path, { start: prefixBytes, end: size - signatureBytes - 1 })
  const hash = createHash("sha256").update(prefix)
  await pipeline(cipherBytes(), digestStream(hash, onBytes), new Writable({ write(_chunk, _encoding, callback) { callback() } }))

  if (!verify(null, hash.digest(), keys.publicKey, signature)) {
    throw new Error("The backup is damaged or was created with a different recovery key.")
  }

  const decipher = createDecipheriv("aes-256-ctr", keys.encryption, prefix.subarray(magic.length))
  await pipeline(cipherBytes(), decipher, createWriteStream(clearPath, { flags: "wx", mode: 0o600 }))
  const clear = await open(clearPath, "r")

  try {
    const length = Buffer.alloc(4)
    await clear.read(length, 0, 4, 0)
    const bytes = length.readUInt32BE()
    if (!bytes || bytes > maxManifestBytes) throw new Error("Invalid backup manifest.")
    const json = Buffer.alloc(bytes)
    const { bytesRead } = await clear.read(json, 0, bytes, 4)
    if (bytesRead !== bytes) throw new Error("Incomplete backup manifest.")
    return { manifest: JSON.parse(json.toString("utf8")), start: 4 + bytes, size: (await clear.stat()).size }
  } finally {
    await clear.close()
  }
}
