import { forwardRef } from "react"
import { twMerge } from "tailwind-merge"

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>

const Input = forwardRef<HTMLInputElement, InputProps>(({ className, type, disabled, ...props }, ref) => {
  return (
    <input
      type={type}
      className={twMerge(
        `
        flex
        w-full
        min-w-0
        rounded-md
        bg-elevated
        border
        border-white/10
        px-3
        py-3
        text-sm
        file:border-0
        file:bg-transparent
        file:text-sm
        file:font-medium
        placeholder:text-neutral-500
        disabled:cursor-not-allowed
        disabled:opacity-50
        focus:outline-none
        focus:border-neon/50
        focus:ring-1
        focus:ring-neon/30
      `,
        disabled && "opacity-75",
        className,
      )}
      disabled={disabled}
      ref={ref}
      {...props}
    />
  )
})

Input.displayName = "Input"

export default Input
