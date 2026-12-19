import * as React from "react"
import { SearchIcon } from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { KindDot, NoteRow } from "@/components/note-row"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { api, type OpenedBook } from "@/lib/api"
import { KINDS } from "@/lib/book"

const EXAMPLES = [
  "make the pricing buttons look nicer",
  "fix the crash in the payment function",
  "build the signup form in React",
  "write the launch email",
]

/** "the task is about "button"" → the reason with the matched word picked out. */
function Reason({ why }: { why: string }) {
  const parts = why.split(/("[^"]+")/)
  return (
    <span>
      {parts.map((part, i) =>
        part.startsWith('"') ? (
          <mark
            key={i}
            className="rounded-sm bg-muted px-1 font-medium text-foreground"
          >
            {part.slice(1, -1)}
          </mark>
        ) : (
          part
        )
      )}
    </span>
  )
}

/** Type a task, see exactly which chapters and notes an AI helper would be handed. */
export function PreviewView() {
  const { notes } = useBookContext()
  const [task, setTask] = React.useState("")
  const [result, setResult] = React.useState<OpenedBook>()

  React.useEffect(() => {
    const t = setTimeout(() => {
      api.open(task).then(setResult, () => setResult(undefined))
    }, 150)
    return () => clearTimeout(t)
  }, [task, notes])

  const total = result?.pages.reduce((sum, p) => sum + p.notes.length, 0) ?? 0

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">
          What helpers get
        </h1>
        <p className="max-w-prose text-sm text-pretty text-muted-foreground">
          Describe a task the way you’d ask an AI helper. This shows the
          chapters it would be handed, and why.
        </p>
      </header>

      <div className="flex flex-col gap-3">
        <InputGroup className="h-11">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder="e.g. build the signup form in React"
            aria-label="Task"
            autoFocus
            className="text-base md:text-sm"
          />
        </InputGroup>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Try</span>
          {EXAMPLES.map((ex) => (
            <Button
              key={ex}
              variant="outline"
              size="xs"
              onClick={() => setTask(ex)}
            >
              {ex}
            </Button>
          ))}
        </div>
      </div>

      {result && (
        <div className="flex flex-col gap-6">
          <p className="text-sm text-muted-foreground">
            {task.trim() ? "For this task" : "With no task yet"}, a helper gets{" "}
            <span className="font-medium text-foreground">
              {result.pages.length}{" "}
              {result.pages.length === 1 ? "chapter" : "chapters"}
            </span>{" "}
            and{" "}
            <span className="font-medium text-foreground">
              {total} {total === 1 ? "note" : "notes"}
            </span>
            .
          </p>
          <ol className="flex flex-col gap-4">
            {result.pages.map(({ page, why, notes: opened }) => (
              <li key={page.name} className="rounded-xl border">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-3">
                  <h2 className="text-sm font-semibold">{page.title}</h2>
                  <span className="text-xs text-muted-foreground">
                    <Reason why={why} />
                  </span>
                  <Badge variant="secondary" className="ml-auto tabular-nums">
                    {opened.length} {opened.length === 1 ? "note" : "notes"}
                  </Badge>
                </div>
                {opened.length ? (
                  <ul className="flex flex-col p-1">
                    {KINDS.flatMap((k) =>
                      opened.filter((n) => n.kind === k)
                    ).map((n) => (
                      <NoteRow key={n.id} note={n} readOnly />
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-3 text-sm text-muted-foreground">
                    Nothing saved here yet.
                  </p>
                )}
              </li>
            ))}
          </ol>
          {result.closed.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>Not opened, but the helper knows they exist:</span>
              {result.closed.map((p) => (
                <Badge key={p.name} variant="outline">
                  {p.title}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}
      <Legend />
    </div>
  )
}

function Legend() {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-4 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <KindDot kind="rule" /> Rule: always do this
      </span>
      <span className="inline-flex items-center gap-1.5">
        <KindDot kind="like" /> Like: my taste
      </span>
      <span className="inline-flex items-center gap-1.5">
        <KindDot kind="avoid" /> Avoid: never do this
      </span>
      <span className="inline-flex items-center gap-1.5">
        <KindDot kind="decision" /> Decision: already decided
      </span>
    </p>
  )
}

export function ForgottenView() {
  const { notes, loading } = useBookContext()
  const gone = notes
    .filter((n) => n.deleted_at || n.superseded_by)
    .sort((a, b) =>
      (b.deleted_at ?? b.updated_at).localeCompare(a.deleted_at ?? a.updated_at)
    )

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">
          Forgotten notes
        </h1>
        <p className="max-w-prose text-sm text-pretty text-muted-foreground">
          Helpers no longer see these. Bring one back and every helper sees it
          again.
        </p>
      </header>
      {!loading && gone.length === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyTitle>Nothing forgotten</EmptyTitle>
            <EmptyDescription>
              Notes you forget show up here, so you can always bring them back.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col">
          {gone.map((n) => (
            <NoteRow key={n.id} note={n} showChapter />
          ))}
        </ul>
      )}
    </div>
  )
}
