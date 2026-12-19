import * as React from "react"
import { FolderIcon, PlusIcon, XIcon } from "lucide-react"

import { useBookContext } from "@/components/book-context"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  FieldSet,
  FieldLegend,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api, type Opens, type Page } from "@/lib/api"
import { DEFAULT_PAGE, titleOf } from "@/lib/book"

/** Everything about a chapter: its name, when it opens, its folders and the chapters it brings along. */
export function ChapterSheet({
  page,
  open,
  onOpenChange,
}: {
  page: Page
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="flex w-full flex-col gap-0 sm:max-w-md"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <SheetHeader className="border-b">
          <SheetTitle>{page.title} settings</SheetTitle>
          <SheetDescription>
            Choose when AI helpers open this chapter.
          </SheetDescription>
        </SheetHeader>
        {open && (
          <ChapterForm
            key={page.name}
            page={page}
            onClose={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function ChapterForm({ page, onClose }: { page: Page; onClose: () => void }) {
  const { pages, notes, run, go } = useBookContext()
  const [title, setTitle] = React.useState(page.title)
  const [about, setAbout] = React.useState(page.about ?? "")
  const [folder, setFolder] = React.useState("")
  const dirty =
    title.trim() !== page.title || about.trim() !== (page.about ?? "")
  const isGeneral = page.name === DEFAULT_PAGE
  const others = pages.filter(
    (p) => p.name !== page.name && !page.includes.includes(p.name)
  )
  const count = notes.filter(
    (n) => n.page === page.name && !n.deleted_at && !n.superseded_by
  ).length

  const change = (changes: Parameters<typeof api.updatePage>[1]) =>
    run(() => api.updatePage(page.name, changes))

  return (
    <>
      <form
        id="chapter-form"
        className="flex-1 overflow-y-auto p-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return
          void change({ title: title.trim(), about: about.trim() })
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="chapter-title">Name</FieldLabel>
            <Input
              id="chapter-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="chapter-about">What goes in it</FieldLabel>
            <Textarea
              id="chapter-about"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              rows={3}
              placeholder="e.g. ads, landing pages, launch posts"
            />
            <FieldDescription>
              These words decide which tasks open the chapter.
            </FieldDescription>
          </Field>
          {!isGeneral && (
            <Field>
              <FieldLabel>Opens</FieldLabel>
              <ToggleGroup
                type="single"
                variant="segmented"
                size="sm"
                spacing={0.5}
                value={page.opens}
                onValueChange={(v) => v && void change({ opens: v as Opens })}
              >
                <ToggleGroupItem value="topic" className="px-3">
                  When a task is about it
                </ToggleGroupItem>
                <ToggleGroupItem value="always" className="px-3">
                  In every task
                </ToggleGroupItem>
              </ToggleGroup>
            </Field>
          )}

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label">Project folders</FieldLegend>
            <FieldDescription>
              Also open this chapter whenever a helper works in one of these
              folders.
            </FieldDescription>
            <div className="flex flex-col gap-1.5">
              {page.folders.map((f) => (
                <div
                  key={f}
                  className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm"
                >
                  <FolderIcon className="text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">
                    {f}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Stop opening in ${f}`}
                    onClick={() => void change({ removeFolder: f })}
                  >
                    <XIcon />
                  </Button>
                </div>
              ))}
              <InputGroup>
                <InputGroupInput
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                  placeholder="/Users/you/code/project"
                  aria-label="Folder path"
                  className="font-mono text-xs"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      if (folder.trim())
                        void change({ addFolder: folder.trim() }).then(() =>
                          setFolder("")
                        )
                    }
                  }}
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    disabled={!folder.trim()}
                    onClick={() =>
                      void change({ addFolder: folder.trim() }).then(() =>
                        setFolder("")
                      )
                    }
                  >
                    Add
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </div>
          </FieldSet>

          <FieldSet>
            <FieldLegend variant="label">Opens with it</FieldLegend>
            <FieldDescription>
              When this chapter opens, these open too.
            </FieldDescription>
            <div className="flex flex-wrap items-center gap-1.5">
              {page.includes.map((n) => (
                <Badge key={n} variant="secondary" className="gap-1 pr-1">
                  {titleOf(pages, n)}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="size-4"
                    aria-label={`Stop opening ${titleOf(pages, n)}`}
                    onClick={() => void change({ removeInclude: n })}
                  >
                    <XIcon />
                  </Button>
                </Badge>
              ))}
              {others.length > 0 && (
                <Select
                  value=""
                  onValueChange={(n) => void change({ addInclude: n })}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-auto gap-1"
                    aria-label="Add a chapter"
                  >
                    <PlusIcon />
                    <SelectValue placeholder="Add a chapter" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {others.map((p) => (
                        <SelectItem key={p.name} value={p.name}>
                          {p.title}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              )}
            </div>
          </FieldSet>

          {!isGeneral && (
            <>
              <FieldSeparator />
              <Field orientation="horizontal" className="justify-between">
                <div className="flex flex-col gap-1">
                  <FieldLabel>Remove chapter</FieldLabel>
                  <FieldDescription>
                    Its {count === 1 ? "note moves" : `${count} notes move`} to
                    General.
                  </FieldDescription>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="destructive" size="sm">
                      Remove
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove {page.title}?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Nothing is lost: its notes move to General, where every
                        helper still sees them.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep it</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={() =>
                          void run(() => api.removePage(page.name)).then(
                            (done) => {
                              if (!done) return
                              onClose()
                              go({ kind: "chapter", name: DEFAULT_PAGE })
                            }
                          )
                        }
                      >
                        Remove chapter
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </Field>
            </>
          )}
        </FieldGroup>
      </form>
      <SheetFooter className="flex-row justify-end border-t">
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button
          type="submit"
          form="chapter-form"
          disabled={!dirty || !title.trim()}
        >
          Save
        </Button>
      </SheetFooter>
    </>
  )
}
