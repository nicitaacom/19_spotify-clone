"use client"

import { Song } from "@/types"
import useOnPlay from "@/hooks/useOnPlay"
import SongItem from "@/components/SongItem"

interface PageContentProps {
  songs: Song[]
}

const PageContent: React.FC<PageContentProps> = ({ songs }) => {
  const onPlay = useOnPlay(songs)

  if (songs.length === 0) {
    return <div className="mt-4 text-neutral-400">No songs available.</div>
  }

  return (
    <div className="catalog-grid mt-4">
      {songs.map((item, index) => (
        <SongItem
          onPlay={onPlay}
          key={item.id}
          data={item}
          priority={index === 0}
        />
      ))}
    </div>
  )
}

export default PageContent
