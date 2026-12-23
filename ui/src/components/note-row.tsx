import * as React from "react"
import {
  ArrowRightLeftIcon,
  EllipsisIcon,
  FolderInputIcon,
  PencilIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { LearningActions } from "@/components/learning-actions"
import { Button } from "@/components/ui/button"
import {
  Menu,
  MenuGroup,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "@/components/ui/menu"
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip"
import { useNoteActions } from "@/hooks/use-note-actions"
import { api, type Kind, type Note } from "@/lib/api"
import {
  ago,
  KIND,
  KINDS,
  LEARNING_PAGE,
  shortAgo,
  sourceLabel,
  titleOf,
} from "@/lib/book"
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

/** A bordered list of notes, split into labelled groups. Every list on the page uses it. */
export function NoteList({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs/5">
      {children}
    </div>
  )
}

export function NoteGroup({
  title,
  meta,
  count,
  children,
}: {
  title: React.ReactNode
  meta?: React.ReactNode
  count?: number
  children: React.ReactNode
}) {
  return (
    <section className="border-b last:border-b-0">
      <h2 className="flex h-8 items-center gap-2 border-b bg-muted/48 px-3 text-xs font-medium">
        {title}
        {meta && (
          <span className="truncate font-normal text-muted-foreground">
            {meta}
          </span>
        )}
        {count !== undefined && (
          <span className="ms-auto text-muted-foreground tabular-nums">
            {count}
          </span>
        )}
      </h2>
      <ul className="divide-y">{children}</ul>
    </section>
  )
}

/** One note on one line: kind, words, why, where it came from, and a menu. */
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
  const { forget } = useNoteActions()
  const from = sourceLabel(note.source)
  const gone = !!(note.deleted_at || note.superseded_by)
  const when = note.deleted_at ?? note.created_at

  return (
    <li className="group/note flex min-h-10 items-start gap-3 px-3 py-2.5 hover:bg-muted/32">
      <Tooltip>
        <TooltipTrigger render={<span className="flex h-5 items-center" />}>
          <KindDot kind={note.kind} />
        </TooltipTrigger>
        <TooltipPopup side="left">
          {KIND[note.kind].label}: {KIND[note.kind].hint.toLowerCase()}
        </TooltipPopup>
      </Tooltip>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p
          className={cn(
            "text-sm/5 text-pretty",
            gone && "text-muted-foreground line-through"
          )}
          onDoubleClick={readOnly || gone ? undefined : () => editNote(note.id)}
        >
          {note.text}
          {note.why && (
            <span className="text-muted-foreground"> — {note.why}</span>
          )}
        </p>
        {note.page === LEARNING_PAGE && !gone && !readOnly && (
          <LearningActions note={note} />
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 text-xs/5 text-muted-foreground">
        {showChapter && (
          <span className="font-medium">{titleOf(pages, note.page)}</span>
        )}
        <Tooltip>
          <TooltipTrigger render={<span className="tabular-nums" />}>
            {from && <span className="max-sm:hidden">{from} · </span>}
            {shortAgo(when)}
          </TooltipTrigger>
          <TooltipPopup>
            {note.deleted_at
              ? `Forgotten ${ago(note.deleted_at)}`
              : `Saved ${ago(note.created_at)}${from ? ` from ${from}` : ""}`}
          </TooltipPopup>
        </Tooltip>

        {!readOnly &&
          (gone ? (
            <Button
              variant="outline"
              size="xs"
              onClick={() => void run(() => api.restore(note.id))}
            >
              <RotateCcwIcon />
              Bring back
            </Button>
          ) : (
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Note options"
                    className="-my-0.5 opacity-0 group-hover/note:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 max-sm:opacity-100"
                  />
                }
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end" className="min-w-44">
                <MenuGroup>
                  <MenuItem onClick={() => editNote(note.id)}>
                    <PencilIcon />
                    Edit
                  </MenuItem>
                  <MenuSub>
                    <MenuSubTrigger>
                      <ArrowRightLeftIcon />
                      Kind
                    </MenuSubTrigger>
                    <MenuSubPopup>
                      <MenuRadioGroup
                        value={note.kind}
                        onValueChange={(kind: Kind) =>
                          void run(() => api.updateNote(note.id, { kind }))
                        }
                      >
                        {KINDS.map((k) => (
                          <MenuRadioItem key={k} value={k}>
                            <KindDot kind={k} />
                            {KIND[k].label}
                          </MenuRadioItem>
                        ))}
                      </MenuRadioGroup>
                    </MenuSubPopup>
                  </MenuSub>
                  <MenuSub>
                    <MenuSubTrigger>
                      <FolderInputIcon />
                      Move to
                    </MenuSubTrigger>
                    <MenuSubPopup>
                      <MenuRadioGroup
                        value={note.page}
                        onValueChange={(page: string) =>
                          void run(() => api.updateNote(note.id, { page }))
                        }
                      >
                        {pages.map((p) => (
                          <MenuRadioItem key={p.name} value={p.name}>
                            {p.title}
                          </MenuRadioItem>
                        ))}
                      </MenuRadioGroup>
                    </MenuSubPopup>
                  </MenuSub>
                </MenuGroup>
                <MenuSeparator />
                <MenuItem
                  variant="destructive"
                  onClick={() => void forget(note)}
                >
                  <Trash2Icon />
                  Forget
                </MenuItem>
              </MenuPopup>
            </Menu>
          ))}
      </div>
    </li>
  )
}
