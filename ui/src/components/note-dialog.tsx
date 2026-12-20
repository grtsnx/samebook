import * as React from "react"

import { useBookContext } from "@/components/book-context"
import { KIND_OPTIONS } from "@/components/note-composer"
import { Segmented } from "@/components/segmented"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { api, type Kind, type Note } from "@/lib/api"
import { KIND } from "@/lib/book"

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
      <DialogPopup className="sm:max-w-lg">
        {note && <NoteForm key={note.id} note={note} onDone={onClose} />}
      </DialogPopup>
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
  const chapters = pages.map((p) => ({ label: p.title, value: p.name }))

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
    <>
      <DialogHeader>
        <DialogTitle>Edit note</DialogTitle>
        <DialogDescription>
          Every AI helper sees the change the next time it reads your book.
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <form
          id="note-form"
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Field invalid={invalid}>
            <FieldLabel>Note</FieldLabel>
            <Textarea
              id="note-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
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
            <Segmented
              label="Kind"
              value={kind}
              onChange={setKind}
              options={KIND_OPTIONS}
            />
            <FieldDescription>{KIND[kind].hint}.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Chapter</FieldLabel>
            <Select
              items={chapters}
              value={page}
              onValueChange={(v) => v && setPage(v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {chapters.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Why</FieldLabel>
            <Input
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              placeholder="Optional. Helps helpers apply it well."
            />
          </Field>
        </form>
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
        <Button type="submit" form="note-form" disabled={invalid}>
          Save changes
        </Button>
      </DialogFooter>
    </>
  )
}
