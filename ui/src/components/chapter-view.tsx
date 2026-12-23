import * as React from "react"
import {
  BookOpenIcon,
  FileTextIcon,
  FolderIcon,
  Settings2Icon,
} from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { ChapterSheet } from "@/components/chapter-sheet"
import { NoteComposer } from "@/components/note-composer"
import { KindDot, NoteGroup, NoteList, NoteRow } from "@/components/note-row"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip"
import { KIND, KINDS, LEARNING_PAGE, isActive, titleOf } from "@/lib/book"

export function ChapterView({ name }: { name: string }) {
  const { pages, notes, guides, loading, go } = useBookContext()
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

  // Learning only holds what AI tools noticed, so there's nothing to write or set up there.
  const learning = page.name === LEARNING_PAGE
  const mine = notes.filter((n) => n.page === page.name && isActive(n))
  const inside = guides.filter((g) => g.page === page.name)
  const openedBy = pages.filter((p) => p.includes.includes(page.name))
  const links = (names: string[]) =>
    names.map((n, i) => (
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
    ))

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <h1 className="truncate text-xl font-semibold tracking-tight">
            {page.title}
          </h1>
          {!learning && (
            <Badge variant={page.opens === "always" ? "default" : "secondary"}>
              <BookOpenIcon />
              {page.opens === "always" ? "Every task" : "When relevant"}
            </Badge>
          )}
          {page.folders.map((f) => (
            <Tooltip key={f}>
              <TooltipTrigger render={<Badge variant="outline" />}>
                <FolderIcon />
                {f.split("/").filter(Boolean).at(-1) ?? f}
              </TooltipTrigger>
              <TooltipPopup>Also opens in {f}</TooltipPopup>
            </Tooltip>
          ))}
          {!learning && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="ms-auto"
                    aria-label="Chapter settings"
                    onClick={() => setSettingsOpen(true)}
                  />
                }
              >
                <Settings2Icon />
              </TooltipTrigger>
              <TooltipPopup>Chapter settings</TooltipPopup>
            </Tooltip>
          )}
        </div>
        {(page.about || page.includes.length > 0 || openedBy.length > 0) && (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
            {page.about && (
              <p className="line-clamp-1 max-w-full" title={page.about}>
                {page.about}
              </p>
            )}
            {page.includes.length > 0 && (
              <span className="text-xs">Also opens {links(page.includes)}</span>
            )}
            {openedBy.length > 0 && (
              <span className="text-xs">
                Opened by {links(openedBy.map((p) => p.name))}
              </span>
            )}
          </div>
        )}
      </header>

      {inside.map((g) => (
        <div
          key={g.name}
          className="flex items-center gap-3 rounded-lg border px-4 py-3 text-sm"
        >
          <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="font-medium">{g.title}</span>
          <span className="truncate text-muted-foreground">
            A page for {g.about}
          </span>
          <Badge variant="secondary" className="ms-auto">
            v{g.version}
          </Badge>
        </div>
      ))}

      {learning ? (
        <p className="text-sm text-pretty text-muted-foreground">
          Your AI tools don’t follow anything here until you put it in a
          chapter.
        </p>
      ) : (
        <NoteComposer chapter={page.name} chapterTitle={page.title} />
      )}

      {mine.length === 0 ? (
        <Empty className="border border-dashed py-10">
          <EmptyHeader>
            <EmptyTitle>
              {learning ? "Nothing to sort" : `Nothing in ${page.title} yet`}
            </EmptyTitle>
            <EmptyDescription>
              {learning
                ? "When an AI tool notices how you like to work, it shows up here."
                : `Add a note above, or tell any AI helper “save this in ${page.title}: …”.`}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <NoteList>
          {KINDS.map((k) => {
            const group = mine.filter((n) => n.kind === k)
            if (!group.length) return null
            return (
              <NoteGroup
                key={k}
                title={
                  <>
                    <KindDot kind={k} />
                    {KIND[k].group}
                  </>
                }
                meta={KIND[k].hint.toLowerCase()}
                count={group.length}
              >
                {group.map((n) => (
                  <NoteRow key={n.id} note={n} />
                ))}
              </NoteGroup>
            )
          })}
        </NoteList>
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
    <div className="flex flex-col gap-4">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  )
}
