"use client"

import { motion, useReducedMotion } from "framer-motion"
import { FiCheck } from "react-icons/fi"

type AccessCheckboxProps = {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  label: string
  description: string
  compact?: boolean
}

export default function AccessCheckbox({ checked, onChange, disabled, label, description, compact = false }: AccessCheckboxProps) {
  const reduceMotion = useReducedMotion()
  return (
    <label className={`group flex cursor-pointer items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] transition-colors hover:border-neon/40 hover:bg-white/[0.06] focus-within:outline focus-within:outline-2 focus-within:outline-neon ${compact ? "px-3 py-2" : "p-3"} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
      <input type="checkbox" className="sr-only" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <motion.span aria-hidden="true" animate={{ scale: checked ? 1 : 0.94, backgroundColor: checked ? "#4ade80" : "rgba(255,255,255,0.03)", borderColor: checked ? "#4ade80" : "rgba(255,255,255,0.3)" }} transition={{ duration: reduceMotion ? 0 : 0.15 }} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-black">
        <motion.span animate={{ scale: checked ? 1 : 0.4, opacity: checked ? 1 : 0 }} transition={{ duration: reduceMotion ? 0 : 0.15 }}><FiCheck size={17} strokeWidth={3} /></motion.span>
      </motion.span>
      <span className="min-w-0"><span className="block text-sm font-medium text-white">{label}</span><span className="mt-0.5 block text-xs text-neutral-400">{description}</span></span>
    </label>
  )
}
