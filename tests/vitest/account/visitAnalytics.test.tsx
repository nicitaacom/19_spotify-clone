import { expect, test, vi } from "vitest"
import { trackVisitAction } from "@/app/actions/trackVisitAction"

const fixture = vi.hoisted(() => ({ insert: vi.fn() }))

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => ({ value: "fixture" }) }),
}))

vi.mock("@/app/utils/deviceIdCookie", () => ({ decryptDeviceId: () => "fixture", DEVICE_ID_COOKIE_NAME: "fixture" }))
vi.mock("@/app/utils/deviceId", () => ({ isValidDeviceId: () => true, encodeDeviceId: () => "encoded-fixture" }))

vi.mock("@/libs/supabaseServer", () => ({
  createServerComponentClient: async () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}))

vi.mock("@/libs/supabaseAdmin", () => ({ supabaseAdmin: {
  from: () => {
    const query = {
      select: () => query, eq: () => query, gte: () => query, order: () => query, limit: () => query,
      maybeSingle: async () => ({ data: null, error: { code: "PGRST205", message: "Could not find public.utm_stats" } }),
      insert: fixture.insert,
    }

    return query
  },
} }))

test("a catalog without optional visit analytics skips inserts and warns once", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  const error = vi.spyOn(console, "error").mockImplementation(() => {})

  try {
    const result = await trackVisitAction(null)
    expect(result).toEqual({ storedDeviceId: "encoded-fixture" })
    await trackVisitAction(null)
    expect(fixture.insert).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledOnce()
    expect(error).not.toHaveBeenCalled()
  } finally {
    warn.mockRestore()
    error.mockRestore()
  }
})
