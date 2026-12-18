"use client"

import { HiOutlineArrowRight } from "react-icons/hi2"
import { useAuthStore } from "@/components/auth/AuthStoreProvider"
import Button from "@/components/Button"

export function SubmitFormButton() {
  const { authMode, isLoading } = useAuthStore()

  const label =
    authMode === "login"
      ? "Continue with credentials"
      : authMode === "register"
        ? "Register with credentials"
        : "Send recovery email"

  return (
    <Button
      className="rounded-2xl border border-neon/20 bg-neon px-4 py-3 text-sm font-semibold text-black hover:bg-neon-strong hover:shadow-neon hover:opacity-100"
      disabled={isLoading}
      type="submit">
      <span className="flex items-center justify-center gap-2">
        <span>{isLoading ? "Please wait..." : label}</span>
        <HiOutlineArrowRight size={16} />
      </span>
    </Button>
  )
}
