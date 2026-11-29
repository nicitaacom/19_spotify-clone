import { redirect } from "next/navigation"

import Header from "@/components/Header"
import { getIsOwner } from "@/libs/getIsOwner"

import SongRequestForm from "./SongRequestForm"

export const metadata = { title: "Suggest a song" }

export default async function SuggestASongPage() {
  const isOwner = await getIsOwner()
  if (isOwner) redirect("/my-songs")

  return (
    <div className="h-full w-full rounded-lg bg-surface text-white">
      <Header>
        <h1 className="text-3xl font-semibold tracking-tight">Suggest a song</h1>
      </Header>
      <SongRequestForm />
    </div>
  )
}
