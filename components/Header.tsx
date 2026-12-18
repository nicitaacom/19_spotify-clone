"use client"

import { useSyncExternalStore } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { twMerge } from "tailwind-merge"
import { RxCaretLeft, RxCaretRight } from "react-icons/rx"
import { HiHome } from "react-icons/hi"
import { BiSearch } from "react-icons/bi"
import { FaUserAlt } from "react-icons/fa"
import toast from "react-hot-toast"

import Button from "./Button"
import { useUser } from "@/app/providers/UserProvider"
import usePlayer from "@/hooks/usePlayer"
import { getProductionAuthUrl, handleAuthAction, shouldUseExternalAuth } from "@/app/utils/handleAuthAction"
import useIsIframeAuth from "@/hooks/useIsIframeAuth"
import useSearchModal from "@/hooks/useSearchModal"
import { useHotkey } from "@/hooks/useHotkey"
import { errorText } from "@/libs/errorText"
import supabaseClient from "@/libs/supabaseClient"

interface HeaderProps {
  children: React.ReactNode
  className?: string
  showAuthActions?: boolean
}

const emptySubscribe = () => () => {}

const CTRL_MODIFIER: Array<"ctrl"> = ["ctrl"]
const META_MODIFIER: Array<"meta"> = ["meta"]

function useHeaderNavigation() {
  const router = useRouter()

  const { user } = useUser()
  const isIframe = useIsIframeAuth()
  const authUrl = getProductionAuthUrl()
  // window.top is a browser-only read - the server's false keeps the 1st render on <button>, same as the
  // server html, then the iframe switches to the <a> link
  const shouldOpenExternalAuth = useSyncExternalStore(emptySubscribe, () => shouldUseExternalAuth({ isIframe }), () => false)
  const searchModal = useSearchModal()

  useHotkey({ hotkey: "k", modifiers: CTRL_MODIFIER, ignoreRepeat: true, onKeyPressFn: searchModal.onOpen })
  useHotkey({ hotkey: "k", modifiers: META_MODIFIER, ignoreRepeat: true, onKeyPressFn: searchModal.onOpen })

  const handleLogout = async () => {
    const { error } = await supabaseClient.auth.signOut()
    usePlayer.getState().reset()
    router.refresh()

    if (error) {
      toast.error(errorText(error))
    } else {
      toast.success("Logged out!")
    }
  }

  return { router, user, isIframe, authUrl, shouldOpenExternalAuth, searchModal, handleLogout }
}

const Header: React.FC<HeaderProps> = ({ children, className, showAuthActions = true }) => {
  const { router, user, isIframe, authUrl, shouldOpenExternalAuth, searchModal, handleLogout } = useHeaderNavigation()

  return (
    // p-4 on a phone: p-6 pr-8 took 56px of a 360px screen and wrapped "Sign up" / "Log in" onto 2 lines each
    <div className={twMerge(`h-fit bg-gradient-to-b from-[#0f1f14] via-[#0b0f0c] to-transparent border-b border-white/5 rounded-lg p-[var(--page-inset)]`, className)}>
      <div className="w-full mb-4 flex justify-between items-center">
        <div className="hidden md:flex gap-x-2 items-center">
          <button
            className="rounded-full bg-surface border border-white/10 flex justify-center items-center hover:border-neon/40 hover:shadow-neon-sm transition"
            onClick={() => router.back()}>
            <RxCaretLeft className="text-white" size={35} />
          </button>
          <button
            className="rounded-full bg-surface border border-white/10 flex justify-center items-center hover:border-neon/40 hover:shadow-neon-sm transition"
            onClick={() => router.forward()}>
            <RxCaretRight className="text-white" size={35} />
          </button>
        </div>
        <div className="flex md:hidden gap-x-2 items-center">
          <button
            aria-label="Home"
            className="rounded-full p-2 bg-surface border border-white/10 flex items-center justify-center hover:border-neon/40 hover:shadow-neon-sm transition"
            onClick={() => router.push("/")}>
            <HiHome className="text-white" size={20} />
          </button>
          <button
            aria-label="Search"
            className="rounded-full p-2 bg-surface border border-white/10 flex items-center justify-center hover:border-neon/40 hover:shadow-neon-sm transition"
            onClick={searchModal.onOpen}>
            <BiSearch className="text-white" size={20} />
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-x-1 whitespace-nowrap sm:gap-x-4">
          {user ? (
            <>
              <Button
                aria-label="Search"
                className="hidden h-10 w-10 shrink-0 items-center justify-center border border-neon/30 bg-elevated p-0 text-neon hover:shadow-neon-sm hover:opacity-100 md:flex"
                onClick={searchModal.onOpen}>
                <BiSearch size={20} aria-hidden="true" />
              </Button>
            </>
          ) : (showAuthActions || shouldOpenExternalAuth) && (
            <>
              <div>
                {shouldOpenExternalAuth && authUrl ? (
                  <Link
                    className="w-full rounded-full border border-transparent px-2 py-3 text-neutral-300 font-medium hover:text-white transition sm:px-3"
                    href={authUrl}
                    target="_blank"
                    rel="noreferrer">
                    Sign up
                  </Link>
                ) : (
                  <Button className="bg-transparent px-2 text-neutral-300 font-medium hover:text-white hover:bg-transparent hover:shadow-none sm:px-3" onClick={() => handleAuthAction({ isIframe })}>
                    Sign up
                  </Button>
                )}
              </div>
              <div>
                {shouldOpenExternalAuth && authUrl ? (
                  <Link
                    className="w-full rounded-full bg-neon border border-transparent px-3 py-2 text-black font-bold hover:bg-neon-strong transition sm:px-6"
                    href={authUrl}
                    target="_blank"
                    rel="noreferrer">
                    Log in
                  </Link>
                ) : (
                  <Button className="bg-neon text-black px-3 py-2 hover:bg-neon-strong hover:opacity-100 sm:px-6" onClick={() => handleAuthAction({ isIframe })}>
                    Log in
                  </Button>
                )}
              </div>
            </>
          )}
          <Link
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-neon/40 bg-elevated text-neon transition-colors hover:border-neon-strong hover:bg-neon-strong hover:text-black focus-visible:outline-neon"
            href="/account"
            aria-label="Account settings"
            title="Account settings">
            <FaUserAlt size={20} aria-hidden="true" />
          </Link>
          {user && <Button onClick={handleLogout} className="w-auto bg-neon text-black hover:bg-neon-strong hover:shadow-neon hover:opacity-100">Logout</Button>}
        </div>
      </div>
      {children}
    </div>
  )
}

export default Header
