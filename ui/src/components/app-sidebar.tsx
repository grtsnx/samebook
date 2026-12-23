import {
  ArchiveIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  ScanSearchIcon,
  SunIcon,
  WaypointsIcon,
} from "lucide-react"

import { useBookContext } from "@/components/book-context"
import { Segmented } from "@/components/segmented"
import { useTheme } from "@/components/theme-provider"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarRail,
} from "@/components/ui/sidebar"
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip"
import { VERSION } from "@/lib/api"
import { isActive } from "@/lib/book"

export function Logo() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className="size-7 shrink-0">
      <rect width="32" height="32" rx="8" className="fill-foreground" />
      <path
        d="M16 10.5c-1.8-1.3-4.3-2-7-2v13c2.7 0 5.2.7 7 2 1.8-1.3 4.3-2 7-2v-13c-2.7 0-5.2.7-7 2Zm0 0v13"
        fill="none"
        strokeWidth="1.8"
        strokeLinejoin="round"
        className="stroke-background"
      />
    </svg>
  )
}

export function AppSidebar() {
  const { pages, notes, skills, loading, view, go, newChapter } =
    useBookContext()
  const active = notes.filter(isActive)
  const forgotten = notes.length - active.length
  const count = (name: string) => active.filter((n) => n.page === name).length

  return (
    <Sidebar variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              onClick={() => go({ kind: "chapter", name: "general" })}
            >
              <Logo />
              <div className="flex flex-col gap-0.5 leading-none">
                <span className="font-semibold">Samebook</span>
                <span className="text-xs text-muted-foreground">
                  {active.length} {active.length === 1 ? "note" : "notes"} · v
                  {VERSION}
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup className="pb-0">
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={view.kind === "map"}
                  onClick={() => go({ kind: "map" })}
                >
                  <WaypointsIcon />
                  <span>Memory map</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Chapters</SidebarGroupLabel>
          <Tooltip>
            <TooltipTrigger
              render={
                <SidebarGroupAction
                  onClick={newChapter}
                  aria-label="New chapter"
                />
              }
            >
              <PlusIcon />
            </TooltipTrigger>
            <TooltipPopup side="right">New chapter</TooltipPopup>
          </Tooltip>
          <SidebarGroupContent>
            <SidebarMenu>
              {loading
                ? [0, 1, 2, 3].map((i) => (
                    <SidebarMenuItem key={i}>
                      <SidebarMenuSkeleton />
                    </SidebarMenuItem>
                  ))
                : pages.map((p) => (
                    <SidebarMenuItem key={p.name}>
                      <SidebarMenuButton
                        isActive={
                          view.kind === "chapter" && view.name === p.name
                        }
                        onClick={() => go({ kind: "chapter", name: p.name })}
                      >
                        <span className="truncate">{p.title}</span>
                      </SidebarMenuButton>
                      {count(p.name) > 0 && (
                        <SidebarMenuBadge className="tabular-nums">
                          {count(p.name)}
                        </SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  ))}
              {skills.length > 0 && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={view.kind === "skills"}
                    onClick={() => go({ kind: "skills" })}
                  >
                    <span className="truncate">Agent skills</span>
                  </SidebarMenuButton>
                  <SidebarMenuBadge className="tabular-nums">
                    {skills.length}
                  </SidebarMenuBadge>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Check</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={view.kind === "preview"}
                  onClick={() => go({ kind: "preview" })}
                >
                  <ScanSearchIcon />
                  <span>What helpers get</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={view.kind === "forgotten"}
                  onClick={() => go({ kind: "forgotten" })}
                >
                  <ArchiveIcon />
                  <span>Forgotten</span>
                </SidebarMenuButton>
                {forgotten > 0 && (
                  <SidebarMenuBadge className="tabular-nums">
                    {forgotten}
                  </SidebarMenuBadge>
                )}
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <ThemeSwitch />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

function ThemeSwitch() {
  const { theme, setTheme } = useTheme()
  return (
    <Segmented
      label="Colour theme"
      value={theme}
      onChange={setTheme}
      className="w-full *:flex-1"
      options={[
        { value: "light", title: "Light", label: <SunIcon /> },
        { value: "dark", title: "Dark", label: <MoonIcon /> },
        { value: "system", title: "Match my computer", label: <MonitorIcon /> },
      ]}
    />
  )
}
