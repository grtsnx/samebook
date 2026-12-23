import * as React from "react"

import {
  api,
  type GuidePage,
  type Note,
  type Page,
  type Skill,
} from "@/lib/api"
import { DEFAULT_PAGE } from "@/lib/book"
import { notify } from "@/lib/notify"

export type View =
  | { kind: "chapter"; name: string }
  | { kind: "preview" }
  | { kind: "forgotten" }
  | { kind: "map" }
  | { kind: "skills" }

/** The view lives in the address bar (#page=design, #map) so links and Back work. */
function readView(): View {
  const hash = decodeURIComponent(location.hash.slice(1))
  if (
    hash === "preview" ||
    hash === "forgotten" ||
    hash === "map" ||
    hash === "skills"
  )
    return { kind: hash }
  const name = /^page=(.+)$/.exec(hash)?.[1]
  return { kind: "chapter", name: name ?? DEFAULT_PAGE }
}

export function viewHash(v: View): string {
  return v.kind === "chapter"
    ? `#page=${encodeURIComponent(v.name)}`
    : `#${v.kind}`
}

export function useView(): [View, (v: View) => void] {
  const [view, setView] = React.useState<View>(readView)
  React.useEffect(() => {
    const onHash = () => setView(readView())
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])
  const go = React.useCallback((v: View) => {
    location.hash = viewHash(v)
  }, [])
  return [view, go]
}

export interface Book {
  pages: Page[]
  /** every note, including forgotten and replaced ones */
  notes: Note[]
  guides: GuidePage[]
  skills: Skill[]
  loading: boolean
  error?: string
  reload: () => Promise<void>
  /** Run a change, then reload. Shows the error if it fails. Returns undefined on failure. */
  run: <T>(change: () => Promise<T>) => Promise<T | undefined>
}

export function useBook(): Book {
  const [pages, setPages] = React.useState<Page[]>([])
  const [notes, setNotes] = React.useState<Note[]>([])
  const [guides, setGuides] = React.useState<GuidePage[]>([])
  const [skills, setSkills] = React.useState<Skill[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string>()

  const reload = React.useCallback(
    () =>
      Promise.all([api.pages(), api.notes(true), api.guides()])
        .then(([p, n, g]) => {
          setPages(p)
          setNotes(n)
          setGuides(g)
          setError(undefined)
        })
        .catch((e: unknown) =>
          setError(e instanceof Error ? e.message : String(e))
        )
        .finally(() => setLoading(false)),
    []
  )

  React.useEffect(() => {
    void reload()
    // Installed skills rarely change, so once is enough. The rest of the page works without them.
    api.skills().then(setSkills, () => {})
    // Notes can change from other helpers while the page is open: refresh when you come back to it.
    const onFocus = () => void reload()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [reload])

  const run = React.useCallback(
    async <T>(change: () => Promise<T>): Promise<T | undefined> => {
      try {
        const result = await change()
        await reload()
        return result
      } catch (e) {
        notify.error(e instanceof Error ? e.message : String(e))
        return undefined
      }
    },
    [reload]
  )

  return { pages, notes, guides, skills, loading, error, reload, run }
}
