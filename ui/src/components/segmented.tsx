import * as React from "react"
import { Toggle } from "@base-ui/react/toggle"
import { ToggleGroup } from "@base-ui/react/toggle-group"

import {
  SegmentedControl,
  SegmentedControlItem,
  type SegmentedControlSize,
} from "@/components/ui/segmented-control"

/** Pick one of a few options: coss's segmented look on Base UI's toggle group. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "sm",
  label,
  className,
}: {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: React.ReactNode; title?: string }[]
  size?: SegmentedControlSize
  label: string
  className?: string
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={(next) => {
        const picked = next[0] as T | undefined
        if (picked) onChange(picked)
      }}
      render={<SegmentedControl size={size} className={className} />}
    >
      {options.map((o) => (
        <Toggle
          key={o.value}
          value={o.value}
          aria-label={o.title}
          render={<SegmentedControlItem />}
        >
          {o.label}
        </Toggle>
      ))}
    </ToggleGroup>
  )
}
