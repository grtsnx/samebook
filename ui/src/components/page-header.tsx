import type * as React from "react"

export function PageHeader({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-pretty text-muted-foreground">{children}</p>
    </header>
  )
}
