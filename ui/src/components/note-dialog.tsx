import * as React from "react"

import { useBookContext } from "@/components/book-context"
import { KindDot } from "@/components/note-row"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api, type Kind, type Note } from "@/lib/api"
import { KIND, KINDS } from "@/lib/book"

/** Change a note's words, kind, chapter or reason. */
export function NoteDialog({
  note,
  onClose,
}: {
  note?: Note
  onClose: () => void
}) {
  return (
    <Dialog open={!!note} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {note && <NoteForm key={note.id} note={note} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function NoteForm({ note, onDone }: { note: Note; onDone: () => void }) {
  const { pages, run } = useBookContext()
  const [text, setText] = React.useState(note.text)
  const [kind, setKind] = React.useState<Kind>(note.kind)
  const [page, setPage] = React.useState(note.page)
  const [why, setWhy] = React.useState(note.why ?? "")
  const invalid = !text.trim()

  const save = async () => {
    if (invalid) return
    const done = await run(() =>
      api.updateNote(note.id, {
        text: text.trim(),
        kind,
        page,
        why: why.trim(),
      })
    )
    if (done) onDone()
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <DialogHeader>
        <DialogTitle>Edit note</DialogTitle>
        <DialogDescription>
          Every AI helper sees the change the next time it reads your book.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={invalid || undefined}>
          <FieldLabel htmlFor="note-text">Note</FieldLabel>
          <Textarea
            id="note-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-invalid={invalid || undefined}
            rows={3}
          />
          {invalid && (
            <FieldDescription>
              Write something for your helpers to remember.
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel>Kind</FieldLabel>
          <ToggleGroup
            type="single"
            variant="segmented"
            size="sm"
            spacing={0.5}
            value={kind}
            onValueChange={(v) => v && setKind(v as Kind)}
          >
            {KINDS.map((k) => (
              <ToggleGroupItem key={k} value={k} className="px-2.5">
                <KindDot kind={k} />
                {KIND[k].label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>{KIND[kind].hint}.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="note-chapter">Chapter</FieldLabel>
          <Select value={page} onValueChange={setPage}>
            <SelectTrigger id="note-chapter" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {pages.map((p) => (
                  <SelectItem key={p.name} value={p.name}>
                    {p.title}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="note-why">Why</FieldLabel>
          <Input
            id="note-why"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            placeholder="Optional. Helps helpers apply it well."
          />
        </Field>
      </FieldGroup>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={invalid}>
          Save changes
        </Button>
      </DialogFooter>
    </form>
  )
}
