"use client"

import React, { useState } from "react"
import { toast } from "react-hot-toast"

import useSubscribeModal from "@/hooks/useSubscribeModal"
import { useUser } from "@/app/providers/UserProvider"
import { errorText } from "@/libs/errorText"
import { postData } from "@/libs/helpers"
import { getStripe } from "@/libs/stripeClient"
import { Price, ProductWithPrice } from "@/types"

import Modal from "./Modal"
import Button from "./Button"

interface SubscribeModalProps {
  products: ProductWithPrice[]
}

const formatPrice = (price: Price) => {
  const priceString = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: price.currency,
    minimumFractionDigits: 0,
  }).format((price?.unit_amount || 0) / 100)

  return priceString
}

function useSubscriptionCheckout() {
  const subscribeModal = useSubscribeModal()
  const { user, isLoading, subscription } = useUser()

  const [priceIdLoading, setPriceIdLoading] = useState<string>()

  const onChange = (open: boolean) => {
    if (!open) {
      subscribeModal.onClose()
    }
  }

  const handleCheckout = async (price: Price) => {
    setPriceIdLoading(price.id)

    if (!user) {
      setPriceIdLoading(undefined)
      return toast.error("Must be logged in")
    }

    if (subscription) {
      setPriceIdLoading(undefined)
      return toast("Already subscribed")
    }

    try {
      const { sessionId } = await postData<{ sessionId: string }>({
        url: "/api/create-checkout-session",
        data: { price },
      })

      const stripe = await getStripe()
      if (!stripe) throw new Error("Stripe.js returned no checkout client.")
      const result = await stripe.redirectToCheckout({ sessionId })
      if (result.error) throw result.error
    } catch (error) {
      return toast.error(errorText(error))
    } finally {
      setPriceIdLoading(undefined)
    }
  }

  return { subscribeModal, isLoading, priceIdLoading, subscription, onChange, handleCheckout }
}

const SubscribeModal: React.FC<SubscribeModalProps> = ({ products }) => {
  const { subscribeModal, isLoading, priceIdLoading, subscription, onChange, handleCheckout } = useSubscriptionCheckout()

  let content = <div className="text-center">No products available.</div>

  if (products.length) {
    content = (
      <div>
        {products.map(product => {
          if (!product.prices?.length) {
            return <div key={product.id}>No prices available</div>
          }

          return product.prices.map(price => (
            <Button
              key={price.id}
              onClick={() => handleCheckout(price)}
              disabled={isLoading || price.id === priceIdLoading}
              className="mb-4">
              {`Subscribe for ${formatPrice(price)} a ${price.interval}`}
            </Button>
          ))
        })}
      </div>
    )
  }

  if (subscription) {
    content = <div className="text-center">Already subscribed.</div>
  }

  return (
    <Modal
      title="Only for premium users"
      description="Listen to music with Spotify Premium"
      isOpen={subscribeModal.isOpen}
      onChange={onChange}>
      {content}
    </Modal>
  )
}

export default SubscribeModal
