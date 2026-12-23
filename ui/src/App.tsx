import * as React from "react"
import { SearchIcon } from "lucide-react"

import { AppSidebar } from "@/components/app-sidebar"
import { BookContext } from "@/components/book-context"
import { ChapterView } from "@/components/chapter-view"
import { MapView } from "@/components/map-view"
import { NewChapterDialog } from "@/components/new-chapter-dialog"
import { NoteDialog } from "@/components/note-dialog"
import { ForgottenView, PreviewView } from "@/components/preview-view"
import { SearchCommand, useSearchShortcut } from "@/components/search-command"
import { SkillsView } from "@/components/skills-view"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { ToastProvider } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useBook, useView, type View } from "@/hooks/use-book"
import { titleOf } from "@/lib/book"
import { cn } from "@/lib/utils"

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

function heading(view: View, pages: Parameters<typeof titleOf>[0]): string {
  if (view.kind === "preview") return "What helpers get"
  if (view.kind === "forgotten") return "Forgotten"
  if (view.kind === "map") return "Memory map"
  if (view.kind === "skills") return "Agent skills"
  return titleOf(pages, view.name)
}

export function App() {
  const book = useBook()
  const [view, go] = useView()
  const [searchOpen, setSearchOpen] = React.useState(false)
  const [chapterOpen, setChapterOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<string>()
  useSearchShortcut(setSearchOpen)

  React.useEffect(() => {
    document.title = `${heading(view, book.pages)} · Samebook`
  }, [view, book.pages])

  const value = React.useMemo(
    () => ({
      ...book,
      view,
      go,
      newChapter: () => setChapterOpen(true),
      editNote: setEditing,
    }),
    [book, view, go]
  )

  return (
    <BookContext.Provider value={value}>
      <ToastProvider>
        <TooltipProvider delay={300}>
          <SidebarProvider>
            <AppSidebar />
            <SidebarInset>
              <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 rounded-t-xl border-b bg-background/90 px-4 backdrop-blur">
                <SidebarTrigger className="-ml-1" />
                <span className="truncate text-sm font-medium">
                  {heading(view, book.pages)}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto w-56 justify-start text-muted-foreground max-sm:w-auto"
                  onClick={() => setSearchOpen(true)}
                >
                  <SearchIcon />
                  <span className="max-sm:sr-only">Search your book</span>
                  <KbdGroup className="ml-auto max-sm:hidden">
                    <Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd>
                    <Kbd>K</Kbd>
                  </KbdGroup>
                </Button>
              </header>
              <main
                className={cn(
                  "mx-auto w-full px-4 py-5 md:px-6 md:py-6",
                  view.kind !== "map" && "max-w-4xl"
                )}
              >
                {book.error ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>Can’t reach your book</EmptyTitle>
                      <EmptyDescription>
                        {book.error}. If you closed the terminal running{" "}
                        <code>samebook ui</code>, start it again.
                      </EmptyDescription>
                    </EmptyHeader>
                    <Button
                      variant="outline"
                      onClick={() => void book.reload()}
                    >
                      Try again
                    </Button>
                  </Empty>
                ) : view.kind === "preview" ? (
                  <PreviewView />
                ) : view.kind === "forgotten" ? (
                  <ForgottenView />
                ) : view.kind === "map" ? (
                  <MapView />
                ) : view.kind === "skills" ? (
                  <SkillsView />
                ) : (
                  <ChapterView name={view.name} />
                )}
              </main>
            </SidebarInset>
          </SidebarProvider>
          <SearchCommand open={searchOpen} onOpenChange={setSearchOpen} />
          <NewChapterDialog open={chapterOpen} onOpenChange={setChapterOpen} />
          <NoteDialog
            note={book.notes.find((n) => n.id === editing)}
            onClose={() => setEditing(undefined)}
          />
        </TooltipProvider>
      </ToastProvider>
    </BookContext.Provider>
  )
}

export default App
