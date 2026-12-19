import * as React from "react"

import type { Book, View } from "@/hooks/use-book"

interface BookContextValue extends Book {
  view: View
  go: (v: View) => void
  /** open the "new chapter" dialog */
  newChapter: () => void
  /** open the edit dialog for a note */
  editNote: (id: string) => void
}

export const BookContext = React.createContext<BookContextValue | null>(null)

export function useBookContext(): BookContextValue {
  const ctx = React.useContext(BookContext)
  if (!ctx) throw new Error("useBookContext must be used inside BookContext")
  return ctx
}
