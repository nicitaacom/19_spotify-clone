import Header from "@/components/Header"
import { getIsOwner } from "@/libs/getIsOwner"
import AccountContent from "./components/AccountContent"

export const revalidate = 0

export default async function Page() {
  const isOwner = await getIsOwner()

  return (
    <div className="bg-surface rounded-lg w-full h-full overflow-x-hidden">
      <Header className="from-[#0f1f14] via-[#0b0f0c]">
        <div className="mx-auto max-w-4xl pb-1">
          <h1 className="text-3xl font-semibold tracking-tight text-white">Account settings</h1>
        </div>
      </Header>
      <AccountContent isOwner={isOwner} />
    </div>
  )
}
