export function musicTextPattern(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[её]/gi, "[её]")
}
