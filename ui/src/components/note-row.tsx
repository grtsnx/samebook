import { toast } from "sonner"
import {
  ArrowRightLeftIcon,
  EllipsisIcon,
  FolderInputIcon,
  PencilIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { api, type Kind, type Note } from "@/lib/api"
import { ago, KIND, KINDS, sourceLabel, titleOf } from "@/lib/book"
import { cn } from "@/lib/utils"

export function KindDot({
  kind,
  className,
}: {
  kind: Kind
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        KIND[kind].dot,
        className
      )}
    />
  )
}

/** One note: its words, why, where it came from, and a menu to change it. */
export function NoteRow({
  note,
  showChapter = false,
  readOnly = false,
}: {
  note: Note
  showChapter?: boolean
  readOnly?: boolean
}) {
  const { pages, run, editNote } = useBookContext()
  const from = sourceLabel(note.source)
  const gone = !!(note.deleted_at || note.superseded_by)

  const forget = async () => {
    const done = await run(() => api.forget(note.id))
    if (done) {
      toast("Forgotten", {
        description: note.text,
        action: {
          label: "Undo",
          onClick: () => void run(() => api.restore(note.id)),
        },
      })
    }
  }

  return (
    <li className="group/note relative flex items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-muted/60">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="flex h-5 items-center">
            <KindDot kind={note.kind} />
          </span>
        </TooltipTrigger>
        <TooltipContent side="left">
          {KIND[note.kind].label}: {KIND[note.kind].hint.toLowerCase()}
        </TooltipContent>
      </Tooltip>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p
          className={cn(
            "text-sm leading-5 text-pretty",
            gone && "text-muted-foreground line-through"
          )}
        >
          {note.text}
        </p>
        {note.why && (
          <p className="text-sm leading-5 text-muted-foreground">{note.why}</p>
        )}
        <p className="text-xs text-muted-foreground/80">
          {showChapter && (
            <span className="font-medium text-muted-foreground">
              {titleOf(pages, note.page)} ·{" "}
            </span>
          )}
          {note.deleted_at ? (
            `Forgotten ${ago(note.deleted_at)}`
          ) : note.superseded_by ? (
            "Replaced by a newer note"
          ) : (
            <>
              Saved {ago(note.created_at)}
              {from && ` from ${from}`}
            </>
          )}
        </p>
      </div>

      {!readOnly &&
        (gone ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void run(() => api.restore(note.id))}
          >
            <RotateCcwIcon data-icon="inline-start" />
            Bring back
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Note options"
                className="opacity-0 group-hover/note:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
              >
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => editNote(note.id)}>
                  <PencilIcon />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <ArrowRightLeftIcon />
                    Kind
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={note.kind}
                      onValueChange={(kind) =>
                        void run(() =>
                          api.updateNote(note.id, { kind: kind as Kind })
                        )
                      }
                    >
                      {KINDS.map((k) => (
                        <DropdownMenuRadioItem key={k} value={k}>
                          <KindDot kind={k} />
                          {KIND[k].label}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <FolderInputIcon />
                    Move to
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={note.page}
                      onValueChange={(page) =>
                        void run(() => api.updateNote(note.id, { page }))
                      }
                    >
                      {pages.map((p) => (
                        <DropdownMenuRadioItem key={p.name} value={p.name}>
                          {p.title}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => void forget()}
                >
                  <Trash2Icon />
                  Forget
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ))}
    </li>
  )
}
