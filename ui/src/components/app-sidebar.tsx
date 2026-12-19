import {
  ArchiveIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  ScanSearchIcon,
  SunIcon,
} from "lucide-react"

import { useBookContext } from "@/components/book-context"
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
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
  const { pages, notes, loading, view, go, newChapter } = useBookContext()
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
        <SidebarGroup>
          <SidebarGroupLabel>Chapters</SidebarGroupLabel>
          <Tooltip>
            <TooltipTrigger asChild>
              <SidebarGroupAction onClick={newChapter} aria-label="New chapter">
                <PlusIcon />
              </SidebarGroupAction>
            </TooltipTrigger>
            <TooltipContent side="right">New chapter</TooltipContent>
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
    <ToggleGroup
      type="single"
      size="sm"
      variant="segmented"
      spacing={0.5}
      value={theme}
      onValueChange={(v) => v && setTheme(v as typeof theme)}
      aria-label="Colour theme"
      className="w-full"
    >
      <ToggleGroupItem value="light" aria-label="Light" className="flex-1">
        <SunIcon />
      </ToggleGroupItem>
      <ToggleGroupItem value="dark" aria-label="Dark" className="flex-1">
        <MoonIcon />
      </ToggleGroupItem>
      <ToggleGroupItem
        value="system"
        aria-label="Match my computer"
        className="flex-1"
      >
        <MonitorIcon />
      </ToggleGroupItem>
    </ToggleGroup>
  )
}
