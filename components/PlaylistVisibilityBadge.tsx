import { PlaylistVisibility } from "@/types"
import { FiGlobe } from "react-icons/fi"

interface PlaylistVisibilityBadgeProps {
  visibility: PlaylistVisibility
}

const visibilityClasses: Record<PlaylistVisibility, string> = {
  public: "bg-neon/10 text-neon/80 border-neon/30",
  unlisted: "bg-amber-500/15 text-amber-200 border-amber-400/30",
  private: "bg-neutral-500/15 text-neutral-200 border-neutral-400/30",
}

const PlaylistVisibilityBadge: React.FC<PlaylistVisibilityBadgeProps> = ({ visibility }) => {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold capitalize ${visibilityClasses[visibility]}`}>
      {visibility === "public" && <FiGlobe aria-hidden="true" />}
      {visibility}
    </span>
  )
}

export default PlaylistVisibilityBadge
