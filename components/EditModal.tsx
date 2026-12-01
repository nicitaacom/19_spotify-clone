"use client"

import { useRef, type FormEventHandler, type ReactNode } from "react"
import { FiCornerDownLeft, FiX } from "react-icons/fi"

import { useHotkey } from "@/hooks/useHotkey"

import Button from "./Button"
import Modal from "./Modal"

const SAVE_HOTKEY_MODIFIERS: Array<"ctrl"> = ["ctrl"]

interface EditModalProps {
  title: string
  description: string
  heading?: string
  isOpen: boolean
  onClose: () => void
  onExitComplete?: () => void
  onSubmit: FormEventHandler<HTMLFormElement>
  isSaving: boolean
  saveDisabled?: boolean
  closeDisabled?: boolean
  saveShortcutPaused?: boolean
  footerMessage?: string
  children: ReactNode
}

export default function EditModal({
  title,
  description,
  heading = title,
  isOpen,
  onClose,
  onExitComplete,
  onSubmit,
  isSaving,
  saveDisabled = false,
  closeDisabled = false,
  saveShortcutPaused = false,
  footerMessage = "Changes apply when saved.",
  children,
}: EditModalProps) {
  const formRef = useRef<HTMLFormElement>(null)
  const isSaveDisabled = isSaving || saveDisabled
  const isSaveShortcutEnabled = !isSaveDisabled && !saveShortcutPaused

  useHotkey({
    hotkey: "Enter",
    modifiers: SAVE_HOTKEY_MODIFIERS,
    ignoreRepeat: true,
    isEnabled: isOpen && isSaveShortcutEnabled,
    onKeyPressFn: () => formRef.current?.requestSubmit(),
  })

  return (
    <Modal
      title={title}
      description={description}
      isOpen={isOpen}
      onChange={open => {
        if (!open && !closeDisabled) onClose()
      }}
      hideHeader
      isShowCloseButton={false}
      contentClassName="flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] flex-col overflow-hidden rounded-none p-0 sm:h-[min(820px,calc(100dvh-2rem))] sm:w-[calc(100%-2rem)] sm:p-0 md:w-[calc(100%-2rem)] md:max-w-[1100px]"
      bodyClassName="flex min-h-0 flex-1 flex-col"
      onExitComplete={onExitComplete}>
      <form ref={formRef} onSubmit={onSubmit} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-12 shrink-0 items-center border-b border-white/30 bg-elevated">
          <div className="min-w-0 flex-1 px-4 text-center text-sm font-semibold text-white">{heading}</div>
          <button type="button" aria-label="Close" disabled={closeDisabled} onClick={onClose} className="flex h-12 w-12 shrink-0 items-center justify-center border-l border-white/30 text-neutral-300 hover:bg-white/10 hover:text-white disabled:opacity-50">
            <FiX size={19} />
          </button>
        </header>
        {children}
        <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-white/10 bg-elevated px-3 py-2 sm:px-4">
          <span className="mr-auto hidden text-xs text-neutral-400 sm:block">{footerMessage}</span>
          <button type="button" disabled={closeDisabled} onClick={onClose} className="min-h-10 px-3 text-sm font-medium text-neutral-300 hover:text-white disabled:opacity-50">Cancel</button>
          <Button disabled={isSaveDisabled} type="submit" aria-keyshortcuts={isSaveShortcutEnabled ? "Control+Enter" : undefined} className="min-h-10 w-auto min-w-28 rounded-none px-4 py-2">
            {isSaving ? "Saving..." : (
              <span className="inline-flex items-center justify-center gap-2">
                <span>Save</span>
                {isSaveShortcutEnabled && (
                  <span aria-hidden="true" title="Keyboard shortcut: Ctrl+Enter" className="inline-flex items-center gap-1 rounded border border-black/20 px-1.5 py-0.5 text-xs font-medium leading-none text-black/75">
                    <kbd>Ctrl</kbd><span>+</span><FiCornerDownLeft size={13} />
                  </span>
                )}
              </span>
            )}
          </Button>
        </footer>
      </form>
    </Modal>
  )
}
