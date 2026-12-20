// Small messages in the corner (coss toasts).
import { toastManager } from "@/components/ui/toast"

interface Action {
  label: string
  onClick: () => void
}

function show(
  type: "success" | "info" | "warning" | "error" | undefined,
  title: string,
  {
    description,
    action,
    timeout,
  }: { description?: string; action?: Action; timeout?: number } = {}
) {
  toastManager.add({
    type,
    title,
    description,
    timeout,
    actionProps: action
      ? { children: action.label, onClick: action.onClick }
      : undefined,
  })
}

export const notify = {
  done: (title: string, opts?: Parameters<typeof show>[2]) =>
    show(undefined, title, opts),
  info: (title: string, opts?: Parameters<typeof show>[2]) =>
    show("info", title, opts),
  warn: (title: string, opts?: Parameters<typeof show>[2]) =>
    show("warning", title, opts),
  error: (title: string) => show("error", title),
}
