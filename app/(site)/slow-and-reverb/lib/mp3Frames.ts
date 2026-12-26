import { id3AudioStart, readFrameHeader } from "../../compress-file/lib/mp3Info"

export interface Mp3Frames {
  offsets: number[] // the byte where each frame starts
  frameSec: number // every frame of one MP3 holds the same length of sound
  duration: number
}

const PIECE_BYTES = 1024 * 1024

/**
 * Where every frame of an MP3 starts, read from the 4-byte frame headers alone (nothing is unpacked).
 * A seek needs it: an <audio> element guesses the byte for a time from the bit rate, and lands seconds
 * (without a Xing header: minutes) away on a file whose bit rate changes.
 * Null for any other format: the element seeks m4a, wav and flac exactly by itself.
 */
export async function indexMp3Frames(file: File): Promise<Mp3Frames | null> {
  if (file.type !== "audio/mpeg" && file.type !== "audio/mp3") return null

  const offsets: number[] = []
  let frameSec = 0
  let inStep = false // false after skipped bytes: a header there counts only when another one follows it
  let offset = id3AudioStart(new Uint8Array(await file.slice(0, 10).arrayBuffer()))

  while (offset < file.size) {
    const piece = new Uint8Array(await file.slice(offset, offset + PIECE_BYTES).arrayBuffer())
    const isLastPiece = offset + piece.length >= file.size
    let cursor = 0

    while (cursor + 4 <= piece.length) {
      const header = readFrameHeader(piece, cursor)
      // a frame and the header after it are read together, so the next piece starts at this frame
      if (header && !isLastPiece && cursor + header.frameBytes + 4 > piece.length) break

      if (!header || (!inStep && !readFrameHeader(piece, cursor + header.frameBytes))) {
        inStep = false
        cursor += 1
        continue
      }

      // the first frame can be the length header (Xing or Info), which holds no sound
      const isLengthHeader = !offsets.length && /Xing|Info/.test(new TextDecoder("latin1").decode(piece.subarray(cursor, cursor + 44)))

      if (!isLengthHeader) {
        offsets.push(offset + cursor)
        frameSec = header.samplesPerFrame / header.sampleRate
      }

      inStep = true
      cursor += header.frameBytes
    }

    // no frame in the first piece: the file is something else under an MP3 name
    if (!offsets.length || !cursor) break
    offset += cursor
  }

  return offsets.length ? { offsets, frameSec, duration: offsets.length * frameSec } : null
}
