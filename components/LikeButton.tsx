"use client"

import { MouseEvent, useEffect, useState } from "react"
import { AiOutlineHeart, AiFillHeart } from "react-icons/ai"
import { useRouter } from "next/navigation"
import { toast } from "react-hot-toast"
import { twMerge } from "tailwind-merge"

import { useUser } from "@/app/providers/UserProvider"
import useIsIframeAuth from "@/hooks/useIsIframeAuth"
import { handleAuthAction } from "@/app/utils/handleAuthAction"
import { errorText } from "@/libs/errorText"
import supabaseClient from "@/libs/supabaseClient"

interface LikeButtonProps {
  songId: string
  className?: string
  iconClassName?: string
  size?: number
  onToggle?: (isLiked: boolean) => void
}

function useLikedSong(songId: string, userId: string | undefined, setIsLiked: React.Dispatch<React.SetStateAction<boolean>>) {
  useEffect(() => {
    if (!userId) return

    const fetchData = async () => {
      const { data, error } = await supabaseClient
        .from("19_liked_songs")
        .select("*")
        .eq("user_id", userId)
        .eq("song_id", Number(songId))
        .maybeSingle()

      if (error) console.log("select liked song error in LikeButton - ", error.message)

      if (data) {
        setIsLiked(true)
      }
    }

    fetchData()
  }, [songId, userId, setIsLiked])
}

function useSongLike(songId: string, onToggle?: LikeButtonProps["onToggle"]) {
  const router = useRouter()

  const { user } = useUser()
  const isIframe = useIsIframeAuth()

  const [isLiked, setIsLiked] = useState<boolean>(false)

  const [prevUserId, setPrevUserId] = useState(user?.id)

  if (user?.id !== prevUserId) {
    setPrevUserId(user?.id)
    if (!user?.id) setIsLiked(false)
  }

  useLikedSong(songId, user?.id, setIsLiked)

  const handleLike = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()

    if (!user) {
      return handleAuthAction({ isIframe })
    }

    if (isLiked) {
      const { error } = await supabaseClient.from("19_liked_songs").delete().eq("user_id", user.id).eq("song_id", Number(songId))

      if (error) {
        toast.error(errorText(error))
      } else {
        setIsLiked(false)
        onToggle?.(false)
      }
    } else {
      const { error } = await supabaseClient.from("19_liked_songs").insert({
        song_id: Number(songId),
        user_id: user.id,
      })

      if (error) {
        toast.error(errorText(error))
      } else {
        setIsLiked(true)
        onToggle?.(true)
      }
    }

    router.refresh()
  }

  return { isLiked, handleLike }
}

const LikeButton: React.FC<LikeButtonProps> = ({ songId, className, iconClassName, size = 25, onToggle }) => {
  const { isLiked, handleLike } = useSongLike(songId, onToggle)

  const Icon = isLiked ? AiFillHeart : AiOutlineHeart

  return (
    <button
      type="button"
      aria-label={isLiked ? "Unlike song" : "Like song"}
      className={twMerge("group/like cursor-pointer transition hover:opacity-100", className)}
      onClick={handleLike}>
      <Icon className={twMerge(isLiked ? "text-green-500" : "text-white", "group-hover/like:text-red-500", iconClassName)} size={size} />
    </button>
  )
}

export default LikeButton
