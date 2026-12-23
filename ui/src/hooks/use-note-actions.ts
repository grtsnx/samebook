import { useBookContext } from "@/components/book-context"
import { api, type Note } from "@/lib/api"
import { titleOf } from "@/lib/book"
import { notify } from "@/lib/notify"

/** Changes that a note offers in more than one place, each with an Undo. */
export function useNoteActions() {
  const { pages, run } = useBookContext()

  const forget = async (note: Note): Promise<boolean> => {
    const done = await run(() => api.forget(note.id))
    if (done)
      notify.done("Forgotten", {
        description: note.text,
        action: {
          label: "Undo",
          onClick: () => void run(() => api.restore(note.id)),
        },
      })
    return !!done
  }

  const moveTo = async (note: Note, page: string): Promise<boolean> => {
    const done = await run(() => api.updateNote(note.id, { page }))
    if (done)
      notify.done(`Saved to ${titleOf(pages, page)}`, {
        description: note.text,
        action: {
          label: "Undo",
          onClick: () =>
            void run(() =>
              api.updateNote(note.id, { page: note.page, tags: note.tags })
            ),
        },
      })
    return !!done
  }

  return { forget, moveTo }
}
