import * as React from "react"
import { SearchIcon } from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { KindDot, NoteGroup, NoteList, NoteRow } from "@/components/note-row"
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
import { KIND, KINDS } from "@/lib/book"

const EXAMPLES = [
  "make the pricing buttons look nicer",
  "fix the crash in the payment function",
  "build the signup form in React",
  "write the launch email",
]

/** "the task is about "button"" → the reason with the matched word picked out. */
function Reason({ why }: { why: string }) {
  return (
    <>
      {why.split(/("[^"]+")/).map((part, i) =>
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
    </>
  )
}

function PageHeader({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-pretty text-muted-foreground">{children}</p>
    </header>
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
    <div className="flex flex-col gap-4">
      <PageHeader title="What helpers get">
        Describe a task the way you’d ask an AI helper, and see which chapters
        it would be handed.
      </PageHeader>

      <div className="flex flex-col gap-2">
        <InputGroup>
          <InputGroupInput
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder="e.g. build the signup form in React"
            aria-label="Task"
            autoFocus
          />
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          {result && (
            <InputGroupAddon
              align="inline-end"
              className="text-xs whitespace-nowrap"
            >
              {result.pages.length} chapters · {total} notes
            </InputGroupAddon>
          )}
        </InputGroup>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Try</span>
          {EXAMPLES.map((ex) => (
            <Button
              key={ex}
              variant={task === ex ? "secondary" : "ghost"}
              size="xs"
              className="text-muted-foreground"
              onClick={() => setTask(ex)}
            >
              {ex}
            </Button>
          ))}
        </div>
      </div>

      {result && (
        <>
          <NoteList>
            {result.pages.map(({ page, why, notes: opened }) => (
              <NoteGroup
                key={page.name}
                title={page.title}
                meta={<Reason why={why} />}
                count={opened.length}
              >
                {opened.length ? (
                  KINDS.flatMap((k) => opened.filter((n) => n.kind === k)).map(
                    (n) => <NoteRow key={n.id} note={n} readOnly />
                  )
                ) : (
                  <li className="px-3 py-2 text-sm text-muted-foreground">
                    Nothing saved here yet.
                  </li>
                )}
              </NoteGroup>
            ))}
          </NoteList>
          {result.closed.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>Not opened (the helper can ask for them):</span>
              {result.closed.map((p) => (
                <Badge key={p.name} variant="outline">
                  {p.title}
                </Badge>
              ))}
            </div>
          )}
        </>
      )}
      <Legend />
    </div>
  )
}

function Legend() {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {KINDS.map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <KindDot kind={k} />
          {KIND[k].label}: {KIND[k].hint.toLowerCase()}
        </span>
      ))}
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
    <div className="flex flex-col gap-4">
      <PageHeader title="Forgotten">
        Helpers no longer see these. Bring one back and every helper sees it
        again.
      </PageHeader>
      {!loading && gone.length === 0 ? (
        <Empty className="border border-dashed py-10">
          <EmptyHeader>
            <EmptyTitle>Nothing forgotten</EmptyTitle>
            <EmptyDescription>
              Notes you forget show up here, so you can always bring them back.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <NoteList>
          <ul className="divide-y">
            {gone.map((n) => (
              <NoteRow key={n.id} note={n} showChapter />
            ))}
          </ul>
        </NoteList>
      )}
    </div>
  )
}
