import { readJsonBody } from "@/libs/errorText"

type RequestOptions = { method?: string; body?: unknown; signal?: AbortSignal }

export async function fetchSongRequestJson<T>(path: string, action: string, { method, body, signal }: RequestOptions = {}) {
  const response = await fetch(path, {
    method, signal, cache: "no-store",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  })

  try {
    return await readJsonBody<T>(response, action)
  } catch (error) {
    if (error instanceof Error && !response.ok) Object.assign(error, { status: response.status })
    throw error
  }
}

export function songRequestResponseStatus(error: unknown) {
  return (error as { status?: number } | null)?.status
}
