import * as React from "react"
import { SearchIcon } from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { NoteList } from "@/components/note-row"
import { PageHeader } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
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

/** Every agent skill on this computer, whichever AI tool it was installed for. */
export function SkillsView() {
  const { skills } = useBookContext()
  const [query, setQuery] = React.useState("")
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = skills.filter((s) => {
    const text = `${s.name} ${s.about} ${s.tools.join(" ")}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Agent skills">
        Every skill installed on this computer. All your AI tools can find them
        here, whichever one you installed them for.
      </PageHeader>
      {skills.length === 0 ? (
        <Empty className="border border-dashed py-10">
          <EmptyHeader>
            <EmptyTitle>No agent skills yet</EmptyTitle>
            <EmptyDescription>
              Install one for any of your AI tools and it shows up here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <InputGroup>
            <InputGroupInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your skills"
              aria-label="Search your skills"
            />
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupAddon
              align="inline-end"
              className="text-xs whitespace-nowrap tabular-nums"
            >
              {found.length} {found.length === 1 ? "skill" : "skills"}
            </InputGroupAddon>
          </InputGroup>
          {found.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No skill matches “{query}”.
            </p>
          ) : (
            <NoteList>
              <ul className="divide-y">
                {found.map((s) => (
                  <li key={s.name} className="flex flex-col gap-1 px-3 py-2.5">
                    <div className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 text-sm font-medium break-words">
                        {s.name}
                      </span>
                      {s.tools.map((tool) => (
                        <Badge key={tool} variant="secondary">
                          {tool}
                        </Badge>
                      ))}
                    </div>
                    <p className="line-clamp-2 text-sm/5 text-muted-foreground">
                      {s.about}
                    </p>
                  </li>
                ))}
              </ul>
            </NoteList>
          )}
        </>
      )}
    </div>
  )
}
