import * as React from "react"

import { useBookContext } from "@/components/book-context"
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
import { Textarea } from "@/components/ui/textarea"
import { api, type Opens } from "@/lib/api"

export const OPENS_OPTIONS: { value: Opens; label: string }[] = [
  { value: "topic", label: "When a task is about it" },
  { value: "always", label: "In every task" },
]

export function NewChapterDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="sm:max-w-md">
        {open && <NewChapterForm onDone={() => onOpenChange(false)} />}
      </DialogPopup>
    </Dialog>
  )
}

function NewChapterForm({ onDone }: { onDone: () => void }) {
  const { pages, run, go } = useBookContext()
  const [name, setName] = React.useState("")
  const [about, setAbout] = React.useState("")
  const [opens, setOpens] = React.useState<Opens>("topic")
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
  const taken = !!slug && pages.some((p) => p.name === slug)

  const create = async () => {
    if (!slug || taken) return
    const page = await run(() =>
      api.addPage({
        name: name.trim(),
        about: about.trim() || undefined,
        opens,
      })
    )
    if (!page) return
    onDone()
    go({ kind: "chapter", name: page.name })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>New chapter</DialogTitle>
        <DialogDescription>
          A chapter keeps related notes together, so helpers only read what a
          task needs.
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <form
          id="new-chapter-form"
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <Field invalid={taken}>
            <FieldLabel>Name</FieldLabel>
            <Input
              id="new-chapter-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Marketing"
              autoFocus
            />
            {taken && (
              <FieldDescription>
                You already have a chapter with that name.
              </FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel>What goes in it</FieldLabel>
            <Textarea
              id="new-chapter-about"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              rows={2}
              placeholder="e.g. ads, landing pages, launch posts, pricing copy"
            />
            <FieldDescription>
              These words decide which tasks open it.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Opens</FieldLabel>
            <Segmented
              label="Opens"
              value={opens}
              onChange={setOpens}
              options={OPENS_OPTIONS}
            />
          </Field>
        </form>
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
        <Button type="submit" form="new-chapter-form" disabled={!slug || taken}>
          Create chapter
        </Button>
      </DialogFooter>
    </>
  )
}
