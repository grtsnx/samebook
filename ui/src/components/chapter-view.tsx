import * as React from "react"
import { BookOpenIcon, FolderIcon, Settings2Icon } from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { ChapterSheet } from "@/components/chapter-sheet"
import { NoteComposer } from "@/components/note-composer"
import { KindDot, NoteRow } from "@/components/note-row"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { KIND, KINDS, isActive, titleOf } from "@/lib/book"

export function ChapterView({ name }: { name: string }) {
  const { pages, notes, loading, go } = useBookContext()
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const page = pages.find((p) => p.name === name)

  if (loading) return <ChapterSkeleton />
  if (!page) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>There’s no chapter called “{name}”</EmptyTitle>
          <EmptyDescription>
            It may have been removed on another computer.
          </EmptyDescription>
        </EmptyHeader>
        <Button
          variant="outline"
          onClick={() => go({ kind: "chapter", name: "general" })}
        >
          Go to General
        </Button>
      </Empty>
    )
  }

  const mine = notes.filter((n) => n.page === page.name && isActive(n))
  const openedBy = pages.filter((p) => p.includes.includes(page.name))

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-balance">
              {page.title}
            </h1>
            {page.about && (
              <p className="max-w-prose text-sm text-pretty text-muted-foreground">
                {page.about}
              </p>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings2Icon data-icon="inline-start" />
            Settings
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={page.opens === "always" ? "default" : "secondary"}>
            <BookOpenIcon data-icon="inline-start" />
            {page.opens === "always"
              ? "Open in every task"
              : "Opens when a task is about it"}
          </Badge>
          {page.folders.map((f) => (
            <Badge key={f} variant="outline" title={f}>
              <FolderIcon data-icon="inline-start" />
              {f.split("/").filter(Boolean).at(-1) ?? f}
            </Badge>
          ))}
          {page.includes.length > 0 && (
            <span className="text-xs text-muted-foreground">
              Also opens{" "}
              {page.includes.map((n, i) => (
                <React.Fragment key={n}>
                  {i > 0 && ", "}
                  <button
                    type="button"
                    className="font-medium text-foreground underline-offset-4 hover:underline"
                    onClick={() => go({ kind: "chapter", name: n })}
                  >
                    {titleOf(pages, n)}
                  </button>
                </React.Fragment>
              ))}
            </span>
          )}
          {openedBy.length > 0 && (
            <span className="text-xs text-muted-foreground">
              Opened by {openedBy.map((p) => p.title).join(", ")}
            </span>
          )}
        </div>
      </header>

      <NoteComposer chapter={page.name} chapterTitle={page.title} />

      {mine.length === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BookOpenIcon />
            </EmptyMedia>
            <EmptyTitle>Nothing in {page.title} yet</EmptyTitle>
            <EmptyDescription>
              Write a note above, or just tell any AI helper something like
              “save this in {page.title}: …”.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-6">
          {KINDS.map((k) => {
            const group = mine.filter((n) => n.kind === k)
            if (!group.length) return null
            return (
              <section
                key={k}
                aria-labelledby={`group-${k}`}
                className="flex flex-col gap-1"
              >
                <h2
                  id={`group-${k}`}
                  className="flex items-center gap-2 px-3 text-xs font-medium text-muted-foreground"
                >
                  <KindDot kind={k} />
                  {KIND[k].group}
                  <span className="font-normal text-muted-foreground/70">
                    · {KIND[k].hint.toLowerCase()}
                  </span>
                  <span className="ml-auto tabular-nums">{group.length}</span>
                </h2>
                <ul className="flex flex-col">
                  {group.map((n) => (
                    <NoteRow key={n.id} note={n} />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}

      <ChapterSheet
        page={page}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
    </div>
  )
}

function ChapterSkeleton() {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-24 w-full" />
      <div className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    </div>
  )
}
