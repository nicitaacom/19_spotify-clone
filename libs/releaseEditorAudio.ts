export function releaseEditorAudioGraph(source: AudioBufferSourceNode | null, ...nodes: (AudioNode | null | undefined)[]) {
  if (source) {
    // Pausing, seeking and replacing a file must not run the natural-end handler.
    source.onended = null

    try {
      source.stop()
    } catch {
      // A source that failed to start still needs its connections released.
    }
  }

  for (const node of [source, ...nodes]) {
    if (!node) continue

    try {
      node.disconnect()
    } catch {
      // Release the rest of the graph even when a node cannot be disconnected.
    }
  }
}

export async function closeEditorAudioContext(context: AudioContext) {
  try {
    await context.close()
  } catch {
    // Continue loading the next file even if the old context was already closed.
  }
}
