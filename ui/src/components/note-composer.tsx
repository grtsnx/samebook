import * as React from "react"
import { CornerDownLeftIcon, PlusIcon } from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { KindDot } from "@/components/note-row"
import { Segmented } from "@/components/segmented"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Kbd } from "@/components/ui/kbd"
import { api, type Kind } from "@/lib/api"
import { KIND, KINDS } from "@/lib/book"
import { notify } from "@/lib/notify"

/** Guess the kind from the words, like the terminal does. */
function guessKind(text: string): Kind | undefined {
  const t = text.trim().toLowerCase()
  if (/^(never|don'?t|do not|avoid|no)\b/.test(t)) return "avoid"
  if (/^(we (use|chose|went|picked|decided)|decided|decision)\b/.test(t))
    return "decision"
  if (/^(i (like|love|prefer)|prefer)\b/.test(t)) return "like"
  if (/^(always|use|must|keep)\b/.test(t)) return "rule"
  return undefined
}

export const COMPOSER_ID = "new-note"

export const KIND_OPTIONS = KINDS.map((k) => ({
  value: k,
  title: `${KIND[k].label}: ${KIND[k].hint}`,
  label: (
    <>
      <KindDot kind={k} />
      {KIND[k].label}
    </>
  ),
}))

/** One line to add a note to the chapter you're looking at. The "why" box shows once you start typing. */
export function NoteComposer({
  chapter,
  chapterTitle,
}: {
  chapter: string
  chapterTitle: string
}) {
  const { run, notes } = useBookContext()
  const [text, setText] = React.useState("")
  const [why, setWhy] = React.useState("")
  const [kind, setKind] = React.useState<Kind>("rule")
  const [picked, setPicked] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const open = text.trim().length > 0

  const onText = (value: string) => {
    setText(value)
    const guess = guessKind(value)
    if (!picked && guess) setKind(guess)
  }
  const pick = (k: Kind) => {
    setKind(k)
    setPicked(true)
  }

  const save = async () => {
    if (!text.trim() || saving) return
    setSaving(true)
    const result = await run(() =>
      api.addNote({
        page: chapter,
        kind,
        text: text.trim(),
        why: why.trim() || undefined,
      })
    )
    setSaving(false)
    if (!result) return
    if (result.existed) {
      notify.info("You already saved that one.")
      return
    }
    setText("")
    setWhy("")
    setKind("rule")
    setPicked(false)
    document.getElementById(COMPOSER_ID)?.focus()
    const clash = result.similar.find((s) => s.opposite) ?? result.similar[0]
    if (clash) {
      const old = notes.find((n) => n.id === clash.note.id) ?? clash.note
      notify.warn(
        clash.opposite
          ? "This seems to go against an older note"
          : "This looks like an older note",
        {
          description: old.text,
          timeout: 12000,
          action: {
            label: "Forget the old one",
            onClick: () => void run(() => api.forget(old.id)),
          },
        }
      )
    }
  }

  const picker = (className: string) => (
    <Segmented
      label="Kind of note"
      value={kind}
      onChange={pick}
      options={KIND_OPTIONS}
      className={className}
    />
  )

  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <InputGroup>
        <InputGroupInput
          id={COMPOSER_ID}
          value={text}
          onChange={(e) => onText(e.target.value)}
          placeholder={`Add a note to ${chapterTitle}…`}
          aria-label={`New note for ${chapterTitle}`}
          autoComplete="off"
        />
        <InputGroupAddon>
          <PlusIcon />
        </InputGroupAddon>
        <InputGroupAddon align="inline-end">
          {picker("max-md:hidden")}
          <Button type="submit" size="xs" disabled={!open || saving}>
            Save
            <Kbd className="-me-1 h-4 min-w-4 bg-primary-foreground/16 text-primary-foreground">
              <CornerDownLeftIcon />
            </Kbd>
          </Button>
        </InputGroupAddon>
      </InputGroup>
      {open && (
        <div className="flex flex-wrap items-center gap-2 ps-1">
          {picker("md:hidden")}
          <Input
            size="sm"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            placeholder="Why? Optional, but it helps helpers apply it well"
            aria-label="Why"
            className="min-w-48 flex-1"
          />
        </div>
      )}
    </form>
  )
}
