import * as React from "react"
import { FolderIcon, PlusIcon, XIcon } from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { OPENS_OPTIONS } from "@/components/new-chapter-dialog"
import { Segmented } from "@/components/segmented"
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu"
import { Separator } from "@/components/ui/separator"
import {
  Sheet,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetPanel,
  SheetPopup,
  SheetTitle,
} from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { api, type Page, type PageChanges } from "@/lib/api"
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
      <SheetPopup variant="inset" className="sm:max-w-md">
        <SheetHeader>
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
      </SheetPopup>
    </Sheet>
  )
}

function Section({
  title,
  hint,
  children,
}: {
  title: string
  hint: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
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

  const change = (changes: PageChanges) =>
    run(() => api.updatePage(page.name, changes))
  const addFolder = () => {
    if (folder.trim())
      void change({ addFolder: folder.trim() }).then(() => setFolder(""))
  }

  return (
    <>
      <SheetPanel className="flex flex-col gap-6">
        <form
          id="chapter-form"
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (title.trim())
              void change({ title: title.trim(), about: about.trim() })
          }}
        >
          <Field>
            <FieldLabel>Name</FieldLabel>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel>What goes in it</FieldLabel>
            <Textarea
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
              <Segmented
                label="Opens"
                value={page.opens}
                onChange={(opens) => void change({ opens })}
                options={OPENS_OPTIONS}
              />
            </Field>
          )}
        </form>

        <Separator />

        <Section
          title="Project folders"
          hint="Also open this chapter whenever a helper works in one of these folders."
        >
          {page.folders.map((f) => (
            <div
              key={f}
              className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
            >
              <FolderIcon className="size-4 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">
                {f}
              </span>
              <Button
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
                  addFolder()
                }
              }}
            />
            <InputGroupAddon align="inline-end">
              <Button
                size="xs"
                variant="ghost"
                disabled={!folder.trim()}
                onClick={addFolder}
              >
                Add
              </Button>
            </InputGroupAddon>
          </InputGroup>
        </Section>

        <Section
          title="Opens with it"
          hint="When this chapter opens, these open too."
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {page.includes.map((n) => (
              <Badge key={n} variant="secondary" className="gap-1 pe-0.5">
                {titleOf(pages, n)}
                <button
                  type="button"
                  className="inline-flex size-4 items-center justify-center rounded-sm hover:bg-foreground/8"
                  aria-label={`Stop opening ${titleOf(pages, n)}`}
                  onClick={() => void change({ removeInclude: n })}
                >
                  <XIcon className="size-3" />
                </button>
              </Badge>
            ))}
            {others.length > 0 && (
              <Menu>
                <MenuTrigger render={<Button variant="outline" size="xs" />}>
                  <PlusIcon />
                  Add a chapter
                </MenuTrigger>
                <MenuPopup align="start">
                  {others.map((p) => (
                    <MenuItem
                      key={p.name}
                      onClick={() => void change({ addInclude: p.name })}
                    >
                      {p.title}
                    </MenuItem>
                  ))}
                </MenuPopup>
              </Menu>
            )}
          </div>
        </Section>

        {!isGeneral && (
          <>
            <Separator />
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <h3 className="text-sm font-medium">Remove chapter</h3>
                <p className="text-xs text-muted-foreground">
                  Its {count === 1 ? "note moves" : `${count} notes move`} to
                  General.
                </p>
              </div>
              <AlertDialog>
                <AlertDialogTrigger
                  render={<Button variant="destructive-outline" size="sm" />}
                >
                  Remove
                </AlertDialogTrigger>
                <AlertDialogPopup>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Remove {page.title}?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Nothing is lost: its notes move to General, where every
                      helper still sees them.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogClose render={<Button variant="ghost" />}>
                      Keep it
                    </AlertDialogClose>
                    <AlertDialogClose
                      render={<Button variant="destructive" />}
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
                    </AlertDialogClose>
                  </AlertDialogFooter>
                </AlertDialogPopup>
              </AlertDialog>
            </div>
          </>
        )}
      </SheetPanel>
      <SheetFooter>
        <Button variant="ghost" onClick={onClose}>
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
