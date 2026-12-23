import * as React from "react"
import { FileTextIcon, XIcon } from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { LearningActions } from "@/components/learning-actions"
import { KindDot } from "@/components/note-row"
import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { useNoteActions } from "@/hooks/use-note-actions"
import type { Note } from "@/lib/api"
import {
  ago,
  isActive,
  KIND,
  KINDS,
  LEARNING_PAGE,
  sourceLabel,
  titleOf,
} from "@/lib/book"
import { layoutMap, Springs, YOU, type Cluster } from "@/lib/memory-map"
import { cn } from "@/lib/utils"

const SKILLS = "skills"
/** Other AI tools save while the map is open, so it looks for new notes this often. */
const REFRESH = 4_000
/** An open map nobody is touching stops drifting, so it doesn't keep the computer busy. */
const REST_AFTER = 60_000
/** Room for the header, the title and the legend around the map. */
const AROUND = 210
const LABEL_ROOM = 130

const labelWidth = (title: string): number =>
  Math.min(168, title.length * 7.6 + 32)
const lessMotion = (): boolean =>
  matchMedia("(prefers-reduced-motion: reduce)").matches

function useSize(): [
  React.RefObject<HTMLDivElement | null>,
  { width: number; height: number } | undefined,
] {
  const ref = React.useRef<HTMLDivElement>(null)
  const [size, setSize] = React.useState<{ width: number; height: number }>()
  React.useLayoutEffect(() => {
    const measure = () => {
      if (!ref.current) return
      const width = ref.current.clientWidth
      const height = Math.max(420, window.innerHeight - AROUND)
      setSize((old) =>
        old?.width === width && old.height === height ? old : { width, height }
      )
    }
    measure()
    const watch = new ResizeObserver(measure)
    if (ref.current) watch.observe(ref.current)
    window.addEventListener("resize", measure)
    return () => {
      watch.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [])
  return [ref, size]
}

/** Everything the AI tools know, as a map you can pull around. */
export function MapView() {
  const { pages, notes, guides, skills, loading, reload } = useBookContext()

  React.useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void reload()
    }, REFRESH)
    return () => clearInterval(timer)
  }, [reload])

  const active = React.useMemo(() => notes.filter(isActive), [notes])
  const waiting = active.filter((n) => n.page === LEARNING_PAGE).length
  const known = active.length - waiting
  const nothing = !active.length && !guides.length && !skills.length

  if (loading) return null
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="What your AI tools know">
        {known} {known === 1 ? "note" : "notes"}
        {waiting > 0 && `, and ${waiting} waiting in Learning`}
      </PageHeader>
      {nothing ? (
        <Empty className="border border-dashed py-10">
          <EmptyHeader>
            <EmptyTitle>Nothing on the map yet</EmptyTitle>
            <EmptyDescription>
              Tell any AI tool something you like, such as “I like big round
              buttons”, and it appears here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Map notes={active} titles={pages} />
      )}
    </div>
  )
}

function Map({
  notes,
  titles: pages,
}: {
  notes: Note[]
  titles: Parameters<typeof titleOf>[0]
}) {
  const { guides, skills, go } = useBookContext()
  const [area, size] = useSize()
  const [openId, setOpenId] = React.useState<string>()
  const [cardLeft, setCardLeft] = React.useState<number>()
  const open = notes.find((n) => n.id === openId)

  // Chapters with something in them. The empty ones would only be clutter.
  const chapters = React.useMemo(
    () =>
      pages
        .map((p) => ({
          page: p,
          notes: notes.filter((n) => n.page === p.name),
          guides: guides.filter((g) => g.page === p.name),
        }))
        .filter((c) => c.notes.length || c.guides.length),
    [pages, notes, guides]
  )
  const layout = React.useMemo(() => {
    if (!size) return undefined
    const clusters: Cluster[] = chapters.map((c) => ({
      id: `chapter:${c.page.name}`,
      width: labelWidth(c.page.title),
      leaves: [
        ...c.guides.map((g) => ({ id: `guide:${g.name}`, wide: true })),
        ...c.notes.map((n) => ({ id: n.id })),
      ],
    }))
    if (skills.length)
      clusters.push({
        id: SKILLS,
        width: labelWidth(`Agent skills ${skills.length}`),
        leaves: [],
      })
    return layoutMap(clusters, size.width, size.height)
  }, [chapters, skills.length, size])

  const { grab, wasDragged } = useSprings(area, layout?.places)
  /** Opens a note, with its card on the other side of the map so it doesn't cover the note. */
  const openNote = (id: string, dot: Element) => {
    const map = dot.closest("[data-map]")!.getBoundingClientRect()
    const { left } = dot.getBoundingClientRect()
    setCardLeft(left > map.left + map.width / 2 ? map.left : undefined)
    setOpenId(id)
  }
  const close = () => {
    const id = openId
    setOpenId(undefined)
    area.current?.querySelector<HTMLElement>(`[data-body="${id}"]`)?.focus()
  }

  /** Which way a name opens, so it stays inside the map. */
  const side = (id: string, parent: string): string => {
    const at = (body?: string): number =>
      (body && layout?.places.get(body)?.rest.x) || 0
    const x = at(YOU) + at(parent) + at(id)
    if (x < LABEL_ROOM) return "left-0"
    return size && x > size.width - LABEL_ROOM
      ? "right-0"
      : "left-1/2 -translate-x-1/2"
  }
  const press = (action: (dot: Element) => void) => (e: React.MouseEvent) => {
    if (!wasDragged()) action(e.currentTarget)
  }

  return (
    <>
      <div
        ref={area}
        data-map
        className="relative select-none"
        style={{ height: layout?.height ?? 420 }}
        onClick={(e) => e.target === e.currentTarget && setOpenId(undefined)}
        onKeyDown={(e) => e.key === "Escape" && openId && close()}
      >
        {layout && (
          <>
            <svg
              aria-hidden
              className="pointer-events-none absolute inset-0 size-full overflow-visible"
            >
              {[...layout.places].map(
                ([id, { parent }]) =>
                  parent && (
                    <line
                      key={id}
                      data-line={id}
                      className={cn(
                        "stroke-foreground/16",
                        id === `chapter:${LEARNING_PAGE}` && "stroke-warning/50"
                      )}
                    />
                  )
              )}
            </svg>

            <div
              data-body={YOU}
              onPointerDown={grab(YOU)}
              className={cn(
                BODY,
                "flex size-16 cursor-grab items-center justify-center rounded-full bg-foreground text-sm font-semibold text-background active:cursor-grabbing"
              )}
            >
              You
            </div>

            {chapters.map(({ page, notes: mine, guides: inside }) => {
              const id = `chapter:${page.name}`
              return (
                <React.Fragment key={page.name}>
                  <Pill
                    id={id}
                    title={page.title}
                    learning={page.name === LEARNING_PAGE}
                    onPointerDown={grab(id)}
                    onClick={press(() =>
                      go({ kind: "chapter", name: page.name })
                    )}
                  />
                  {inside.map((g) => (
                    <button
                      key={g.name}
                      type="button"
                      data-body={`guide:${g.name}`}
                      onPointerDown={grab(`guide:${g.name}`)}
                      onClick={press(() =>
                        go({ kind: "chapter", name: page.name })
                      )}
                      aria-label={`${g.title}, a page in ${page.title}`}
                      className={cn(
                        BODY,
                        "flex h-9 w-7 items-center justify-center rounded-md bg-foreground text-background"
                      )}
                    >
                      <FileTextIcon className="size-4" />
                      <span className="absolute top-full mt-1 text-xs text-foreground">
                        {g.title}
                      </span>
                    </button>
                  ))}
                  {mine.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      data-body={n.id}
                      onPointerDown={grab(n.id)}
                      onClick={press((dot) => openNote(n.id, dot))}
                      aria-label={`${KIND[n.kind].label} in ${page.title}: ${n.text}`}
                      className={cn(
                        BODY,
                        "group/dot flex size-8 items-center justify-center rounded-full hover:z-20 focus-visible:z-20"
                      )}
                    >
                      <span
                        className={cn(
                          "size-4 rounded-full transition-transform duration-150 group-hover/dot:scale-125",
                          page.name === LEARNING_PAGE
                            ? cn("border-2 bg-background", KIND[n.kind].ring)
                            : KIND[n.kind].dot,
                          n.id === openId &&
                            "ring-2 ring-foreground ring-offset-3 ring-offset-background"
                        )}
                      />
                      <span
                        aria-hidden
                        className={cn(
                          "pointer-events-none absolute top-full line-clamp-2 w-max max-w-56 rounded-md border bg-popover px-2.5 py-1.5 text-left text-xs/4 text-popover-foreground opacity-0 transition-opacity duration-150 group-focus-visible/dot:opacity-100 [@media(hover:hover)]:group-hover/dot:opacity-100",
                          side(n.id, id)
                        )}
                      >
                        {n.text}
                      </span>
                    </button>
                  ))}
                </React.Fragment>
              )
            })}

            {skills.length > 0 && (
              <Pill
                id={SKILLS}
                title="Agent skills"
                count={skills.length}
                onPointerDown={grab(SKILLS)}
                onClick={press(() => go({ kind: "skills" }))}
              />
            )}
          </>
        )}
      </div>

      <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
        {KINDS.map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <KindDot kind={k} />
            {KIND[k].label}
          </span>
        ))}
      </p>
      {open && (
        <NoteCard key={open.id} note={open} left={cardLeft} onClose={close} />
      )}
    </>
  )
}

/** Shared by everything that floats. Its position comes from the springs, not from React. */
const BODY =
  "absolute top-0 left-0 touch-none outline-none will-change-transform focus-visible:ring-2 focus-visible:ring-ring"

function Pill({
  id,
  title,
  count,
  learning = false,
  ...events
}: {
  id: string
  title: string
  count?: number
  learning?: boolean
  onPointerDown: React.PointerEventHandler
  onClick: React.MouseEventHandler
}) {
  return (
    <button
      type="button"
      data-body={id}
      className={cn(
        BODY,
        "z-10 flex h-9 max-w-42 items-center gap-2 rounded-full border bg-card px-4 text-sm font-medium text-card-foreground hover:bg-accent",
        learning && "border-warning text-warning-foreground"
      )}
      {...events}
    >
      <span className="truncate">{title}</span>
      {count !== undefined && (
        <span className="text-muted-foreground tabular-nums">{count}</span>
      )}
    </button>
  )
}

/** The note you picked: a card in the corner, or along the bottom on a phone. */
function NoteCard({
  note,
  left,
  onClose,
}: {
  note: Note
  /** where its left edge goes on a big screen. Without it, the card sits on the right */
  left?: number
  onClose: () => void
}) {
  const { pages, editNote } = useBookContext()
  const { forget } = useNoteActions()
  const waiting = note.page === LEARNING_PAGE
  const from = sourceLabel(note.source)

  return (
    <aside
      aria-live="polite"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      style={
        {
          "--left": left === undefined ? "auto" : `${left}px`,
        } as React.CSSProperties
      }
      className={cn(
        "fixed inset-x-3 bottom-3 z-30 flex animate-in flex-col gap-3 rounded-2xl border bg-popover p-5 text-popover-foreground shadow-lg duration-200 fade-in slide-in-from-bottom-4 motion-reduce:animate-none sm:bottom-6 sm:left-(--left) sm:w-94",
        left === undefined ? "sm:right-6" : "sm:right-auto"
      )}
    >
      <div className="flex items-center gap-2 text-xs font-medium">
        <KindDot kind={note.kind} />
        <span className={waiting ? "text-warning-foreground" : undefined}>
          {waiting
            ? "Waiting in Learning"
            : `${KIND[note.kind].label} in ${titleOf(pages, note.page)}`}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          className="-my-1 ms-auto -me-1.5"
          aria-label="Close"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </div>
      <p className="max-h-48 overflow-y-auto text-base font-medium break-words">
        {note.text}
      </p>
      <p className="text-sm text-pretty text-muted-foreground">
        {note.why && <>{note.why.replace(/[.\s]+$/, "")}. </>}
        {from ? `From ${from}, ` : "Saved "}
        {ago(note.created_at)}
      </p>
      {waiting ? (
        <LearningActions note={note} onDone={onClose} />
      ) : (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => editNote(note.id)}>
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              if (await forget(note)) onClose()
            }}
          >
            Forget it
          </Button>
        </div>
      )}
    </aside>
  )
}

/** Runs the springs and moves the elements marked data-body and data-line. */
function useSprings(
  area: React.RefObject<HTMLDivElement | null>,
  places: ReturnType<typeof layoutMap>["places"] | undefined
) {
  const springs = React.useRef<Springs>(null)
  const wake = React.useRef<() => void>(() => {})
  const dragged = React.useRef(false)

  React.useLayoutEffect(() => {
    if (!area.current || !places) return
    springs.current ??= new Springs()
    const world = springs.current
    const still = lessMotion()
    world.arrange(places, still)

    const items = [...places].map(([id, { parent }]) => ({
      id,
      parent,
      element: area.current!.querySelector<HTMLElement>(`[data-body="${id}"]`),
      line: area.current!.querySelector<SVGLineElement>(`[data-line="${id}"]`),
    }))
    const draw = () => {
      for (const { id, parent, element, line } of items) {
        const { x, y } = world.bodies.get(id)!
        if (element)
          element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`
        const end = parent && world.bodies.get(parent)
        if (!line || !end) continue
        line.setAttribute("x1", String(end.x))
        line.setAttribute("y1", String(end.y))
        line.setAttribute("x2", String(x))
        line.setAttribute("y2", String(y))
      }
    }

    let frame = 0
    let last = 0
    let touched = performance.now()
    const tick = (now: number) => {
      // Coming back to a hidden tab counts as a short pause, not one long jump.
      const seconds = last ? Math.min((now - last) / 1000, 0.05) : 0.016
      last = now
      if (still) world.settle()
      else world.step(seconds, now / 1000)
      draw()
      const resting = still || now - touched > REST_AFTER
      frame = resting ? 0 : requestAnimationFrame(tick)
      if (resting) last = 0
    }
    wake.current = () => {
      touched = performance.now()
      if (!frame) frame = requestAnimationFrame(tick)
    }
    const stir = () => wake.current()
    window.addEventListener("pointermove", stir)
    draw()
    stir()
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("pointermove", stir)
    }
  }, [area, places])

  const grab = (id: string) => (e: React.PointerEvent) => {
    const world = springs.current
    const body = world?.bodies.get(id)
    if (!world || !body || !area.current || e.button !== 0) return
    dragged.current = false
    const element = e.currentTarget
    const { width, height } = area.current.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY }
    const from = { x: body.x, y: body.y }
    const inside = (v: number, most: number) => Math.min(Math.max(v, 0), most)
    element.setPointerCapture(e.pointerId)

    const move = (event: Event) => {
      const { clientX, clientY } = event as PointerEvent
      const by = { x: clientX - start.x, y: clientY - start.y }
      // A few pixels is a shaky click, not a pull.
      if (!dragged.current && Math.hypot(by.x, by.y) < 5) return
      dragged.current = true
      world.hold(id, {
        x: inside(from.x + by.x, width),
        y: inside(from.y + by.y, height),
      })
      wake.current()
    }
    const drop = () => {
      world.release()
      wake.current()
      element.removeEventListener("pointermove", move)
      element.removeEventListener("pointerup", drop)
      element.removeEventListener("pointercancel", drop)
    }
    element.addEventListener("pointermove", move)
    element.addEventListener("pointerup", drop)
    element.addEventListener("pointercancel", drop)
  }

  /** True for the click that ends a pull. Only counts once, so the next click or key press works. */
  const wasDragged = (): boolean => {
    const was = dragged.current
    dragged.current = false
    return was
  }
  return { grab, wasDragged }
}
