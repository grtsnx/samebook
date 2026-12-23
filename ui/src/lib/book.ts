// Words and small helpers shared across the page.
import { LEARNING_PAGE, SUGGESTED } from "@core/types.ts"

import type { Kind, Note, Page } from "@/lib/api"

export { LEARNING_PAGE }

export const KINDS: Kind[] = ["rule", "like", "avoid", "decision"]

export const KIND: Record<
  Kind,
  { label: string; group: string; hint: string; dot: string; ring: string }
> = {
  rule: {
    label: "Rule",
    group: "Rules",
    hint: "Always do this",
    dot: "bg-kind-rule",
    ring: "border-kind-rule",
  },
  like: {
    label: "Like",
    group: "Likes",
    hint: "My taste",
    dot: "bg-kind-like",
    ring: "border-kind-like",
  },
  avoid: {
    label: "Avoid",
    group: "Avoid",
    hint: "Never do this",
    dot: "bg-kind-avoid",
    ring: "border-kind-avoid",
  },
  decision: {
    label: "Decision",
    group: "Decisions",
    hint: "Already decided",
    dot: "bg-kind-decision",
    ring: "border-kind-decision",
  },
}

export const DEFAULT_PAGE = "general"

/** Where a note came from, in plain words. */
export function sourceLabel(source?: string): string | undefined {
  if (!source) return undefined
  const s = source.toLowerCase()
  if (s === "terminal") return "Terminal"
  if (s === "samebook ui") return "This page"
  if (s.includes("claude")) return "Claude Code"
  if (s.includes("codex")) return "Codex"
  if (s.includes("cursor")) return "Cursor"
  if (s.includes("gemini")) return "Gemini"
  if (s === "import") return "Import"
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
  pages.find((p) => p.name === name)?.title ??
  name.charAt(0).toUpperCase() + name.slice(1)

/** The chapter that something in Learning may belong in. */
export const suggestedPage = (n: Note): string =>
  n.tags.find((t) => t.startsWith(SUGGESTED))?.slice(SUGGESTED.length) ||
  DEFAULT_PAGE

export const isActive = (n: Note): boolean => !n.deleted_at && !n.superseded_by

/** Compact age for lists: "now", "5m", "3h", "2d", "4w", "Mar 3". */
export function shortAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return "now"
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  if (s < 604800) return `${Math.floor(s / 86400)}d`
  if (s < 2592000) return `${Math.floor(s / 604800)}w`
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })
}
