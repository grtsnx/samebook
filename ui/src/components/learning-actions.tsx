import { useBookContext } from "@/components/book-context"
import { Button } from "@/components/ui/button"
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu"
import { useNoteActions } from "@/hooks/use-note-actions"
import type { Note } from "@/lib/api"
import { LEARNING_PAGE, suggestedPage, titleOf } from "@/lib/book"
import { cn } from "@/lib/utils"

/** What to do with something an AI tool noticed: keep it in a chapter, or forget it. */
export function LearningActions({
  note,
  onDone,
  className,
}: {
  note: Note
  onDone?: () => void
  className?: string
}) {
  const { pages } = useBookContext()
  const { forget, moveTo } = useNoteActions()
  const suggested = suggestedPage(note)
  const others = pages.filter(
    (p) => p.name !== suggested && p.name !== LEARNING_PAGE
  )
  const act = async (change: Promise<boolean>) => {
    if (await change) onDone?.()
  }

  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-2 *:first:col-span-2 sm:flex sm:flex-wrap",
        className
      )}
    >
      <Button size="sm" onClick={() => void act(moveTo(note, suggested))}>
        Put in {titleOf(pages, suggested)}
      </Button>
      <Menu>
        <MenuTrigger render={<Button variant="outline" size="sm" />}>
          Another chapter
        </MenuTrigger>
        <MenuPopup>
          {others.map((p) => (
            <MenuItem
              key={p.name}
              onClick={() => void act(moveTo(note, p.name))}
            >
              {p.title}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
      <Button variant="ghost" size="sm" onClick={() => void act(forget(note))}>
        Forget it
      </Button>
    </div>
  )
}
