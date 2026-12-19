import * as React from "react"

import { useBookContext } from "@/components/book-context"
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
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api, type Opens } from "@/lib/api"

export function NewChapterDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && <NewChapterForm onDone={() => onOpenChange(false)} />}
      </DialogContent>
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
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault()
        void create()
      }}
    >
      <DialogHeader>
        <DialogTitle>New chapter</DialogTitle>
        <DialogDescription>
          A chapter keeps related notes together, so helpers only read what a
          task needs.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={taken || undefined}>
          <FieldLabel htmlFor="new-chapter-name">Name</FieldLabel>
          <Input
            id="new-chapter-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Marketing"
            autoFocus
            aria-invalid={taken || undefined}
          />
          {taken && (
            <FieldDescription>
              You already have a chapter with that name.
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="new-chapter-about">What goes in it</FieldLabel>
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
          <ToggleGroup
            type="single"
            variant="segmented"
            size="sm"
            spacing={0.5}
            value={opens}
            onValueChange={(v) => v && setOpens(v as Opens)}
          >
            <ToggleGroupItem value="topic" className="px-3">
              When a task is about it
            </ToggleGroupItem>
            <ToggleGroupItem value="always" className="px-3">
              In every task
            </ToggleGroupItem>
          </ToggleGroup>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={!slug || taken}>
          Create chapter
        </Button>
      </DialogFooter>
    </form>
  )
}
