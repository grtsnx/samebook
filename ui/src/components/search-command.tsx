import * as React from "react"
import {
  ArchiveIcon,
  BookIcon,
  PencilLineIcon,
  PlusIcon,
  ScanSearchIcon,
} from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { COMPOSER_ID } from "@/components/note-composer"
import { KindDot } from "@/components/note-row"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import { isActive, titleOf } from "@/lib/book"

/** ⌘K: jump to a chapter, find a note, or start something new. */
export function SearchCommand({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { pages, notes, go, newChapter, editNote, view } = useBookContext()
  const active = notes.filter(isActive)

  const pick = (action: () => void) => {
    onOpenChange(false)
    action()
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Search your book"
      description="Find a note or a chapter"
    >
      <Command>
        <CommandInput placeholder="Search notes and chapters…" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandGroup heading="Actions">
            <CommandItem
              onSelect={() =>
                pick(() => {
                  if (view.kind !== "chapter")
                    go({ kind: "chapter", name: "general" })
                  setTimeout(
                    () => document.getElementById(COMPOSER_ID)?.focus(),
                    50
                  )
                })
              }
            >
              <PencilLineIcon />
              New note
            </CommandItem>
            <CommandItem onSelect={() => pick(newChapter)}>
              <PlusIcon />
              New chapter
            </CommandItem>
            <CommandItem onSelect={() => pick(() => go({ kind: "preview" }))}>
              <ScanSearchIcon />
              What helpers get
            </CommandItem>
            <CommandItem onSelect={() => pick(() => go({ kind: "forgotten" }))}>
              <ArchiveIcon />
              Forgotten notes
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Chapters">
            {pages.map((p) => (
              <CommandItem
                key={p.name}
                value={`chapter ${p.title} ${p.name}`}
                onSelect={() =>
                  pick(() => go({ kind: "chapter", name: p.name }))
                }
              >
                <BookIcon />
                {p.title}
              </CommandItem>
            ))}
          </CommandGroup>
          {active.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Notes">
                {active.map((n) => (
                  <CommandItem
                    key={n.id}
                    value={`${n.text} ${n.why ?? ""} ${n.id}`}
                    onSelect={() =>
                      pick(() => {
                        go({ kind: "chapter", name: n.page })
                        editNote(n.id)
                      })
                    }
                  >
                    <KindDot kind={n.kind} />
                    <span className="truncate">{n.text}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                      {titleOf(pages, n.page)}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}

/** Open the search with ⌘K / Ctrl+K. */
export function useSearchShortcut(
  setOpen: React.Dispatch<React.SetStateAction<boolean>>
) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [setOpen])
}
