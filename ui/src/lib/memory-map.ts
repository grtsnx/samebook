// Where everything on the memory map sits, and the springs that make it bounce.
// No React and no page in here, so it can be tested on its own.

export interface Point {
  x: number
  y: number
}

/** A dot, or a whole page such as Taste, which needs room for its name. */
export interface Leaf {
  id: string
  wide?: boolean
}

export interface Cluster {
  id: string
  /** width of the chapter's label */
  width: number
  leaves: Leaf[]
}

/** A chapter, with how closely its notes are packed: 1 is roomy, less is tighter. */
interface Sized extends Cluster {
  pack: number
  /** the space between its label and the first ring */
  gap: number
}

export interface Place {
  /** what it hangs from. Nothing for "You", which sits still in the middle */
  parent?: string
  /** where it rests, measured from its parent */
  rest: Point
}

export interface MapLayout {
  height: number
  places: Map<string, Place>
}

export const YOU = "you"
const YOU_RADIUS = 56
const EDGE = 12
const RING_GAP = 32
/** The part of a ring that stays empty, where the line to "You" comes in. */
const OPEN_PART = 0.86
/** Narrower than this, notes sit closer to their chapter. */
const NARROW = 720

const space = (leaf: Leaf, pack: number): number => (leaf.wide ? 76 : 32 * pack)
const sum = (leaves: Leaf[], pack: number): number =>
  leaves.reduce((total, leaf) => total + space(leaf, pack), 0)

/** Splits a chapter's notes into rings, filling the inner one first. */
function rings(cluster: Sized): { radius: number; leaves: Leaf[] }[] {
  const found: { radius: number; leaves: Leaf[] }[] = []
  let radius = Math.max(40, cluster.width / 2) + cluster.gap
  let ring: Leaf[] = []
  for (const leaf of cluster.leaves) {
    if (sum([...ring, leaf], cluster.pack) > 2 * Math.PI * radius * OPEN_PART) {
      found.push({ radius, leaves: ring })
      ring = []
      radius += RING_GAP * cluster.pack
    }
    ring.push(leaf)
  }
  return ring.length ? [...found, { radius, leaves: ring }] : found
}

/** How far a chapter reaches from its middle, with all its notes. */
function reach(cluster: Sized): number {
  const outer = rings(cluster).at(-1)?.radius
  const wide = cluster.leaves.some((leaf) => leaf.wide)
  return outer ? outer + (wide ? 36 : 18) : cluster.width / 2 + 10
}

/** Packs a chapter's notes as closely as it takes to fit the width, but never so close that they touch. */
function fit(cluster: Cluster, width: number): Sized {
  const gap = width < NARROW ? 24 : 42
  const packs = [1, 0.9, 0.8, 0.7].map((pack) => ({ ...cluster, pack, gap }))
  return (
    packs.find((sized) => reach(sized) * 2 <= width - EDGE * 2) ?? packs.at(-1)!
  )
}

/** Places a chapter's notes on its rings, fanned out on the side facing away from "You". */
function placeLeaves(
  cluster: Sized,
  away: number,
  places: Map<string, Place>
): void {
  for (const { radius, leaves } of rings(cluster)) {
    const room = 2 * Math.PI * radius * OPEN_PART
    const stretch = Math.min(1.6, room / sum(leaves, cluster.pack))
    let along = (-sum(leaves, cluster.pack) * stretch) / 2
    for (const leaf of leaves) {
      const own = space(leaf, cluster.pack) * stretch
      const angle = away + (along + own / 2) / radius
      along += own
      places.set(leaf.id, {
        parent: cluster.id,
        rest: { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius },
      })
    }
  }
}

/** Chapters in a circle around "You", pushed apart until none of them touch. */
function around(
  clusters: Sized[],
  width: number,
  height: number
): Map<string, Point> {
  const middle = { x: width / 2, y: height / 2 }
  const spots = clusters.map((cluster, i) => {
    const angle = -Math.PI * 0.7 + (i / clusters.length) * Math.PI * 2
    const r = reach(cluster)
    return {
      id: cluster.id,
      r,
      x: middle.x + Math.cos(angle) * (width / 2 - r - EDGE),
      y: middle.y + Math.sin(angle) * Math.max(height / 2 - r, r),
    }
  })
  const you = { id: YOU, r: YOU_RADIUS, ...middle }
  const all = [you, ...spots]
  for (let round = 0; round < 600; round++) {
    let touching = false
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]
        const b = all[j]
        const dx = b.x - a.x
        const dy = b.y - a.y || 0.01
        const apart = Math.hypot(dx, dy)
        const overlap = a.r + b.r + 4 - apart
        if (overlap <= 0) continue
        touching = true
        // More push up and down than sideways, because the page can grow taller but not wider.
        const x = (dx / apart) * overlap * 0.4
        const y =
          Math.sign(dy) * Math.max(Math.abs(dy / apart), 0.35) * overlap * 0.6
        if (a !== you) {
          a.x -= x
          a.y -= y
        }
        b.x += x
        b.y += y
      }
    }
    for (const s of spots)
      s.x = Math.min(Math.max(s.x, s.r + EDGE), width - s.r - EDGE)
    if (!touching) break
  }
  return new Map(all.map(({ id, x, y }) => [id, { x, y }]))
}

/** Lays out the whole map. It always fits the width, and grows taller when the book needs it. */
export function layoutMap(
  chapters: Cluster[],
  width: number,
  height: number
): MapLayout {
  const clusters = chapters.map((chapter) => fit(chapter, width))
  const spots = around(clusters, width, height)
  const sizes = new Map([
    [YOU, YOU_RADIUS],
    ...clusters.map((c): [string, number] => [c.id, reach(c)]),
  ])
  const edges = [...spots].map(([id, { y }]) => [
    y - sizes.get(id)!,
    y + sizes.get(id)!,
  ])
  const top = Math.min(...edges.map((e) => e[0])) - EDGE
  const bottom = Math.max(...edges.map((e) => e[1])) + EDGE
  const tall = Math.max(height, bottom - top)
  const down = (tall - (bottom - top)) / 2 - top

  const you = spots.get(YOU)!
  const places = new Map<string, Place>([
    [YOU, { rest: { x: you.x, y: you.y + down } }],
  ])
  for (const cluster of clusters) {
    const spot = spots.get(cluster.id)!
    const rest = { x: spot.x - you.x, y: spot.y - you.y }
    places.set(cluster.id, { parent: YOU, rest })
    placeLeaves(cluster, Math.atan2(rest.y, rest.x), places)
  }
  return { height: tall, places }
}

interface Body extends Point {
  vx: number
  vy: number
  place: Place
  /** where in its drifting it starts, so they don't all move together */
  phase: number
}

const PULL = 110
const DRAG = 9
const DRIFT = 2.5

/** Everything on the map, held in place by springs. Pull one and what hangs from it follows. */
export class Springs {
  readonly bodies = new Map<string, Body>()
  private held?: { id: string; at: Point }

  /** Moves to a new layout. New things grow out of what they hang from, and things that moved fly there. */
  arrange(places: Map<string, Place>, still = false): void {
    for (const id of this.bodies.keys())
      if (!places.has(id)) this.bodies.delete(id)
    // Parents come before what hangs from them, so a parent is always there to start from.
    for (const [id, place] of places) {
      const known = this.bodies.get(id)
      if (known) known.place = place
      else {
        const from = place.parent ? this.bodies.get(place.parent)! : place.rest
        this.bodies.set(id, {
          x: from.x,
          y: from.y,
          vx: 0,
          vy: 0,
          place,
          phase: this.bodies.size * 2.4,
        })
      }
    }
    if (still) this.settle()
  }

  hold(id: string, at: Point): void {
    this.held = { id, at }
  }

  release(): void {
    this.held = undefined
  }

  private target({ place, phase }: Body, time: number, drift: number): Point {
    const parent = place.parent ? this.bodies.get(place.parent) : undefined
    return {
      x: (parent?.x ?? 0) + place.rest.x + Math.sin(time * 0.7 + phase) * drift,
      y: (parent?.y ?? 0) + place.rest.y + Math.cos(time * 0.6 + phase) * drift,
    }
  }

  /** Moves everything on by `seconds`. */
  step(seconds: number, time: number): void {
    // Small steps keep the springs steady when the page has been slow.
    const steps = Math.max(1, Math.ceil(seconds / 0.017))
    const dt = seconds / steps
    for (let i = 0; i < steps; i++) {
      for (const [id, body] of this.bodies) {
        const held = this.held?.id === id ? this.held.at : undefined
        if (held) {
          body.vx = (held.x - body.x) / Math.max(seconds, 0.008) / 3
          body.vy = (held.y - body.y) / Math.max(seconds, 0.008) / 3
          body.x = held.x
          body.y = held.y
          continue
        }
        const to = this.target(body, time, body.place.parent ? DRIFT : 0)
        body.vx += ((to.x - body.x) * PULL - body.vx * DRAG) * dt
        body.vy += ((to.y - body.y) * PULL - body.vy * DRAG) * dt
        body.x += body.vx * dt
        body.y += body.vy * dt
      }
    }
  }

  /** Puts everything where it belongs at once, for people who asked for less motion. */
  settle(): void {
    for (const [id, body] of this.bodies) {
      const at = this.held?.id === id ? this.held.at : this.target(body, 0, 0)
      Object.assign(body, at, { vx: 0, vy: 0 })
    }
  }
}
