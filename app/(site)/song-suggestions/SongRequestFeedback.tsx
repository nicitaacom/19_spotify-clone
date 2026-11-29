import { FiAlertCircle, FiCheckCircle, FiRotateCcw, FiXCircle } from "react-icons/fi"

import type { ReviewFeedback } from "./useSongRequestReview"

const feedbackStyles = {
  approved: { Icon: FiCheckCircle, colors: "border-emerald-400/30 bg-emerald-400/10 text-neon", iconColor: "text-emerald-300" },
  rejected: { Icon: FiXCircle, colors: "border-rose-400/30 bg-rose-400/10 text-neon", iconColor: "text-rose-300" },
  reset: { Icon: FiRotateCcw, colors: "border-neon/20 bg-neon/5 text-neon", iconColor: "text-neon" },
  error: { Icon: FiAlertCircle, colors: "border-red-400/30 bg-red-400/10 text-red-200", iconColor: "text-red-300" },
}

export default function SongRequestFeedback({ kind, message }: ReviewFeedback | { kind: "error"; message: string }) {
  const { Icon, colors, iconColor } = feedbackStyles[kind]
  return (
    <p role={kind === "error" ? "alert" : "status"} className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm ${colors}`}>
      <Icon aria-hidden="true" size={18} className={`mt-px shrink-0 ${iconColor}`} />
      <span className="min-w-0 break-words">{message}</span>
    </p>
  )
}
