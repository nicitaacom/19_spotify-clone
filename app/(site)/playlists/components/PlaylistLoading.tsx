"use client"

import { BounceLoader } from "react-spinners"

import Box from "@/components/Box"

export default function PlaylistLoading() {
  return (
    <Box className="playlist-loading grid h-full place-items-center">
      <div role="status" aria-label="Loading playlists">
        <BounceLoader color="#22c55e" size={40} />
      </div>
    </Box>
  )
}
