import { MPEGDecoder } from "mpg123-decoder"

const PIECE_BYTES = 64 * 1024 // one piece unpacks in about 15 ms, short enough to keep the page smooth
const SLICE_SAMPLES = 1152 // one low and one high are kept per this many samples

/**
 * The outline of an MP3 for the wave: [low, high, low, high, ...], a pair per 1152 samples.
 * Unpacked piece by piece and thrown away, so a 60 minute song keeps about 1 MB here, not 1.4 GB.
 * Stops early when `isStale` turns true (another file was dropped).
 */
export async function readMp3Peaks(file: File, isStale: () => boolean): Promise<Float32Array> {
  const decoder = new MPEGDecoder()
  await decoder.ready
  const peaks: number[] = []

  try {
    for (let offset = 0; offset < file.size && !isStale(); offset += PIECE_BYTES) {
      const decoded = decoder.decode(new Uint8Array(await file.slice(offset, offset + PIECE_BYTES).arrayBuffer()))
      const samples = decoded.channelData[0]

      for (let start = 0; start < decoded.samplesDecoded; start += SLICE_SAMPLES) {
        const end = Math.min(start + SLICE_SAMPLES, decoded.samplesDecoded)
        let low = 0
        let high = 0

        for (let i = start; i < end; i++) {
          if (samples[i] < low) low = samples[i]
          if (samples[i] > high) high = samples[i]
        }

        peaks.push(low, high)
      }

      await new Promise(resolve => setTimeout(resolve, 0))
    }
  } finally {
    decoder.free()
  }

  if (!peaks.length && !isStale()) throw new Error(`mpg123-decoder found no sound in "${file.name}".`)
  return new Float32Array(peaks)
}
