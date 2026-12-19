import * as React from "react"
import { toast } from "sonner"
import { CornerDownLeftIcon } from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { KindDot } from "@/components/note-row"
import { Button } from "@/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api, type Kind } from "@/lib/api"
import { KIND, KINDS } from "@/lib/book"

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

/** Write a note straight into the chapter you're looking at. */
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

  const onText = (value: string) => {
    setText(value)
    const guess = guessKind(value)
    if (!picked && guess) setKind(guess)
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
      toast.info("You already saved that one.")
      return
    }
    setText("")
    setWhy("")
    setKind("rule")
    setPicked(false)
    const clash = result.similar.find((s) => s.opposite) ?? result.similar[0]
    if (clash) {
      const old = notes.find((n) => n.id === clash.note.id) ?? clash.note
      toast.warning(
        clash.opposite
          ? "This seems to go against an older note"
          : "This looks like an older note",
        {
          description: old.text,
          duration: 12000,
          action: {
            label: "Forget the old one",
            onClick: () => void run(() => api.forget(old.id)),
          },
        }
      )
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <InputGroup className="has-[textarea:focus-visible]:ring-[3px]">
        <InputGroupTextarea
          id={COMPOSER_ID}
          value={text}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              void save()
            }
          }}
          placeholder={`Add to ${chapterTitle}. e.g. “No purple gradients”`}
          aria-label={`New note for ${chapterTitle}`}
          className="min-h-14 text-sm"
          rows={2}
        />
        <InputGroupAddon align="block-end" className="flex-wrap gap-2 border-t">
          <ToggleGroup
            type="single"
            size="sm"
            variant="segmented"
            spacing={0.5}
            value={kind}
            aria-label="Kind of note"
            onValueChange={(v) => {
              if (!v) return
              setKind(v as Kind)
              setPicked(true)
            }}
          >
            {KINDS.map((k) => (
              <ToggleGroupItem
                key={k}
                value={k}
                aria-label={`${KIND[k].label}: ${KIND[k].hint}`}
                className="px-2.5"
              >
                <KindDot kind={k} />
                {KIND[k].label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Input
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            placeholder="Why? (optional)"
            aria-label="Why"
            className="h-7 min-w-32 flex-1 border-transparent bg-transparent px-2 shadow-none focus-visible:border-transparent focus-visible:ring-0 dark:bg-transparent"
          />
          <Button type="submit" size="sm" disabled={!text.trim() || saving}>
            Save
            <Kbd
              data-icon="inline-end"
              className="bg-primary-foreground/15 text-primary-foreground"
            >
              <CornerDownLeftIcon />
            </Kbd>
          </Button>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
