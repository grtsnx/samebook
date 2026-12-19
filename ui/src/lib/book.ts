// Words and small helpers shared across the page.
import type { Kind, Note, Page } from "@/lib/api"

export const KINDS: Kind[] = ["rule", "like", "avoid", "decision"]

export const KIND: Record<
  Kind,
  { label: string; group: string; hint: string; dot: string }
> = {
  rule: {
    label: "Rule",
    group: "Rules",
    hint: "Always do this",
    dot: "bg-kind-rule",
  },
  like: {
    label: "Like",
    group: "Likes",
    hint: "My taste",
    dot: "bg-kind-like",
  },
  avoid: {
    label: "Avoid",
    group: "Avoid",
    hint: "Never do this",
    dot: "bg-kind-avoid",
  },
  decision: {
    label: "Decision",
    group: "Decisions",
    hint: "Already decided",
    dot: "bg-kind-decision",
  },
}

export const DEFAULT_PAGE = "general"

/** Where a note came from, in plain words. */
export function sourceLabel(source?: string): string | undefined {
  if (!source) return undefined
  const s = source.toLowerCase()
  if (s === "terminal") return "the terminal"
  if (s === "samebook ui") return "this page"
  if (s.includes("claude")) return "Claude Code"
  if (s.includes("codex")) return "Codex"
  if (s.includes("cursor")) return "Cursor"
  if (s.includes("gemini")) return "Gemini"
  if (s === "import") return "an import"
  return source
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
/** "just now", "3 hours ago", "last week" */
export function ago(iso: string): string {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ]
  for (const [unit, size] of steps)
    if (Math.abs(seconds) >= size)
      return rtf.format(Math.round(seconds / size), unit)
  return "just now"
}

/** "Opens for colours, layout, spacing…" */
export function opensSummary(p: Page): string {
  if (p.opens === "always") return "Always open"
  if (!p.about) return "Opens when a task mentions it"
  const words = p.about
    .replace(/^[^:]*:\s*/, "")
    .split(/,\s*/)
    .slice(0, 3)
    .join(", ")
  return `Opens for ${words}…`
}

export const titleOf = (pages: Page[], name: string): string =>
  pages.find((p) => p.name === name)?.title ?? name

export const isActive = (n: Note): boolean => !n.deleted_at && !n.superseded_by
