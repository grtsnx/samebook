import * as React from "react"
import {
  ArchiveIcon,
  BookIcon,
  PencilLineIcon,
  PlusIcon,
  ScanSearchIcon,
  WandSparklesIcon,
  WaypointsIcon,
} from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { COMPOSER_ID } from "@/components/note-composer"
import { KindDot } from "@/components/note-row"
import {
  Command,
  CommandCollection,
  CommandDialog,
  CommandDialogPopup,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import type { Kind } from "@/lib/api"
import { isActive, titleOf } from "@/lib/book"

interface Entry {
  value: string
  label: string
  icon?: React.ReactNode
  kind?: Kind
  hint?: string
  run: () => void
}
interface Group {
  value: string
  items: Entry[]
}

/** ⌘K: jump to a chapter, find a note, or start something new. */
export function SearchCommand({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { pages, notes, go, newChapter, editNote, view } = useBookContext()

  const groups: Group[] = [
    {
      value: "Actions",
      items: [
        {
          value: "new-note",
          label: "New note",
          icon: <PencilLineIcon />,
          run: () => {
            if (view.kind !== "chapter")
              go({ kind: "chapter", name: "general" })
            setTimeout(() => document.getElementById(COMPOSER_ID)?.focus(), 80)
          },
        },
        {
          value: "new-chapter",
          label: "New chapter",
          icon: <PlusIcon />,
          run: newChapter,
        },
        {
          value: "map",
          label: "Memory map",
          icon: <WaypointsIcon />,
          run: () => go({ kind: "map" }),
        },
        {
          value: "skills",
          label: "Agent skills",
          icon: <WandSparklesIcon />,
          run: () => go({ kind: "skills" }),
        },
        {
          value: "preview",
          label: "What helpers get",
          icon: <ScanSearchIcon />,
          run: () => go({ kind: "preview" }),
        },
        {
          value: "forgotten",
          label: "Forgotten notes",
          icon: <ArchiveIcon />,
          run: () => go({ kind: "forgotten" }),
        },
      ],
    },
    {
      value: "Chapters",
      items: pages.map((p) => ({
        value: `chapter:${p.name}`,
        label: p.title,
        icon: <BookIcon />,
        run: () => go({ kind: "chapter", name: p.name }),
      })),
    },
    {
      value: "Notes",
      items: notes.filter(isActive).map((n) => ({
        value: `note:${n.id}`,
        label: n.why ? `${n.text} — ${n.why}` : n.text,
        kind: n.kind,
        hint: titleOf(pages, n.page),
        run: () => {
          go({ kind: "chapter", name: n.page })
          editNote(n.id)
        },
      })),
    },
  ].filter((g) => g.items.length > 0)

  const pick = (entry: Entry) => {
    onOpenChange(false)
    entry.run()
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandDialogPopup>
        <Command
          items={groups}
          itemToStringValue={(item: unknown) => (item as Entry).label}
        >
          <CommandInput placeholder="Search notes and chapters…" />
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandList>
            {(group: Group, index: number) => (
              <React.Fragment key={group.value}>
                {index > 0 && <CommandSeparator />}
                <CommandGroup items={group.items}>
                  <CommandGroupLabel>{group.value}</CommandGroupLabel>
                  <CommandCollection>
                    {(entry: Entry) => (
                      <CommandItem
                        key={entry.value}
                        value={entry}
                        onClick={() => pick(entry)}
                      >
                        {entry.kind ? (
                          <KindDot kind={entry.kind} className="mx-1" />
                        ) : (
                          entry.icon
                        )}
                        <span className="truncate">{entry.label}</span>
                        {entry.hint && (
                          <span className="ms-auto shrink-0 text-xs text-muted-foreground">
                            {entry.hint}
                          </span>
                        )}
                      </CommandItem>
                    )}
                  </CommandCollection>
                </CommandGroup>
              </React.Fragment>
            )}
          </CommandList>
        </Command>
      </CommandDialogPopup>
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
