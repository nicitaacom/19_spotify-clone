"use client"

import { useId, useState } from "react"
import { FiAlertTriangle } from "react-icons/fi"

import { ModalContainer } from "@/app/features/backup/ModalContainer"
import { useAreYouSureModals } from "@/store/modals/useAreYouSureModals"

interface AreYouSureModalProps {
  isOpen: boolean
  label: string
  message: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  requiredConfirmation?: string
}

// Generic yes/no confirmation body. The provider passes the copy per modal id; confirm/cancel
// resolve the promise the caller is awaiting via the store.
export function AreYouSureModal({
  isOpen,
  label,
  message,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  requiredConfirmation,
}: AreYouSureModalProps) {
  const { handleConfirm, handleCancel } = useAreYouSureModals()
  const [confirmation, setConfirmation] = useState("")
  const confirmationId = useId()
  const canConfirm = !requiredConfirmation || confirmation === requiredConfirmation

  const cancel = () => {
    setConfirmation("")
    handleCancel()
  }

  const confirm = () => {
    if (!canConfirm) return
    setConfirmation("")
    handleConfirm()
  }

  return (
    <ModalContainer isOpen={isOpen} onClose={cancel} label={label} classNamePanel="max-w-[420px]">
      <div className="flex flex-col gap-y-5">
        <div className="flex items-start gap-x-3 text-sm text-neutral-300">
          <FiAlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-400" />
          <div className="break-words">{message}</div>
        </div>

        {requiredConfirmation && (
          <label htmlFor={confirmationId} className="space-y-2 text-sm text-neutral-300">
            <span className="block">Type <strong className="text-white">{requiredConfirmation}</strong> to confirm</span>
            <input id={confirmationId} type="text" autoComplete="off" value={confirmation}
              onChange={event => setConfirmation(event.target.value)}
              className="w-full rounded-md border border-white/15 bg-elevated px-3 py-2 text-white outline-none focus:border-neon" />
          </label>
        )}

        <div className="flex gap-x-3">
          <button
            type="button"
            onClick={cancel}
            className="
              flex-1 rounded-md border border-white/10 bg-elevated px-4 py-2.5
              text-sm font-semibold text-neutral-300
              hover:bg-elevated/80 transition
            ">
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={!canConfirm}
            className="
              flex-1 rounded-md bg-red-500/90 px-4 py-2.5
              text-sm font-bold text-white
              hover:bg-red-500 transition disabled:cursor-not-allowed disabled:opacity-40
            ">
            {confirmLabel}
          </button>
        </div>
      </div>
    </ModalContainer>
  )
}
