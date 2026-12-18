import { expect, test, vi } from "vitest"

const getUser = vi.hoisted(() => vi.fn())
vi.mock("@/libs/supabaseServer", () => ({ createRouteHandlerClient: async () => ({ auth: { getUser } }) }))

import { requireUser } from "@/app/api/backup/requireUser"

test("verifies the supplied upload token with Supabase", async () => {
  getUser.mockResolvedValueOnce({ data: { user: { id: "admin", email: "admin@example.test" } } })
  const result = await requireUser(new Request("https://example.test/api/songs", { headers: { Authorization: "Bearer valid-token" } }))
  expect(getUser).toHaveBeenLastCalledWith("valid-token")
  expect(result).toMatchObject({ userId: "admin" })
})

test("rejects an invalid upload token", async () => {
  getUser.mockResolvedValueOnce({ data: { user: null } })
  const result = await requireUser(new Request("https://example.test/api/songs", { headers: { Authorization: "Bearer invalid-token" } }))
  expect(getUser).toHaveBeenLastCalledWith("invalid-token")
  expect(result).toMatchObject({ status: 401 })
})
