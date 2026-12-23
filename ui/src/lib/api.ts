// Talking to the local Samebook server. Every request carries the secret token the server
// put in the page, so other websites can't read or change the book.
import type {
  AddResult,
  Kind,
  Note,
  OpenedBook,
  Opens,
  Page,
  PageChanges,
} from "@core/types.ts"

export type { AddResult, Kind, Note, OpenedBook, Opens, Page, PageChanges }

const meta = (name: string): string =>
  document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? ""

const TOKEN = import.meta.env.VITE_SAMEBOOK_TOKEN ?? meta("samebook-token")
export const VERSION = meta("samebook-version").replace(/^__.*__$/, "dev")

async function call<T>(
  method: string,
  path: string,
  body?: unknown
): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { "x-samebook-token": TOKEN, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok)
    throw new Error(data.error ?? `Something went wrong (${res.status})`)
  return data
}

const page = (name: string): string => `/pages/${encodeURIComponent(name)}`

/** A whole page of rules inside a chapter, such as Taste in Design. */
export interface GuidePage {
  name: string
  title: string
  version: string
  about: string
  page: string
}

/** A set of instructions installed for one or more AI tools. */
export interface Skill {
  name: string
  about: string
  tools: string[]
}

export interface NoteInput {
  page: string
  kind: Kind
  text: string
  why?: string
  tags?: string[]
}

export const api = {
  pages: () => call<Page[]>("GET", "/pages"),
  guides: () => call<GuidePage[]>("GET", "/guides"),
  skills: () => call<Skill[]>("GET", "/skills"),
  notes: (inactive = false) =>
    call<Note[]>("GET", `/notes${inactive ? "?inactive=1" : ""}`),
  addNote: (note: NoteInput) => call<AddResult>("POST", "/notes", note),
  updateNote: (id: string, changes: Partial<NoteInput>) =>
    call<Note>("PATCH", `/notes/${id}`, changes),
  forget: (id: string) => call<Note>("DELETE", `/notes/${id}`),
  restore: (id: string) => call<Note>("POST", `/notes/${id}/restore`),
  addPage: (p: { name: string; about?: string; opens?: Opens }) =>
    call<Page>("POST", "/pages", { ...p, title: p.name }),
  updatePage: (name: string, changes: PageChanges) =>
    call<Page>("PATCH", page(name), changes),
  removePage: (name: string) => call<Page>("DELETE", page(name)),
  open: (topic: string) =>
    call<OpenedBook>("GET", `/open?topic=${encodeURIComponent(topic)}`),
}
