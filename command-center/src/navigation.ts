import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
export const views = [
  { id: "workflows", label: "Workflows" },
  { id: "agents", label: "Agent Registry" },
  { id: "agent-room", label: "Agent Room" },
  { id: "workspace", label: "Workspace" },
  { id: "changes", label: "Changes" },
  { id: "git", label: "Git" },
  { id: "preview", label: "Preview" },
  { id: "verification", label: "Verification" },
  { id: "logs", label: "Logs" },
  { id: "history", label: "Run History" },
  { id: "settings", label: "Settings" },
  { id: "settings-providers", label: "Provider Connections" },
  { id: "settings-permissions", label: "Permissions and Execution" },
] as const;
export const primaryViews = ["workflows", "agent-room", "workspace", "settings"] as const;
export const roomViews = ["agent-room", "agents", "verification", "history", "logs"] as const;
export const workspaceViews = ["workspace", "changes", "git", "preview"] as const;
export const settingsViews = ["settings", "settings-providers", "settings-permissions"] as const;
const paths: Record<string, string> = {
  agents: "agent-room/agents",
  workspace: "workspace/files",
  changes: "workspace/changes",
  git: "workspace/git",
  preview: "workspace/preview",
  verification: "agent-room/verification",
  logs: "agent-room/events",
  history: "agent-room/history",
  settings: "settings/appearance",
  "settings-providers": "settings/providers",
  "settings-permissions": "settings/permissions",
};
export const routePath = (id: string) => paths[id] ?? id;
export const primaryFor = (id: string) =>
  workspaceViews.includes(id as (typeof workspaceViews)[number])
    ? "workspace"
    : roomViews.includes(id as (typeof roomViews)[number])
      ? "agent-room"
      : settingsViews.includes(id as (typeof settingsViews)[number])
        ? "settings"
        : id;
type View = (typeof views)[number]["id"];
function currentView(): View {
  const raw = window.location.hash.replace(/^#\/?/, "");
  const value = views.find((item) => routePath(item.id) === raw)?.id ?? raw;
  const legacy: Record<string, View> = {
    main: "agent-room",
    configuration: "settings",
    history: "logs",
  };
  return (
    views.find((item) => item.id === value)?.id ??
    (Object.hasOwn(legacy, value) ? legacy[value]! : "agent-room")
  );
}
export function useNavigation() {
  const [view, setView] = useState<View>(currentView);
  const main = useRef<HTMLElement>(null),
    positions = useRef<Partial<Record<View, number>>>({});
  useEffect(() => {
    const update = () => setView(currentView());
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  useLayoutEffect(() => {
    document.title = `THALA · ${views.find((item) => item.id === view)!.label}`;
    if (main.current) {
      main.current.scrollTop = positions.current[view] ?? 0;
      main.current.focus({ preventScroll: true });
    }
  }, [view]);
  function navigate(event: MouseEvent<HTMLAnchorElement>, next: View) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    if (next === view) return;
    if (main.current) positions.current[view] = main.current.scrollTop;
    window.history.pushState(null, "", `#/${routePath(next)}`);
    setView(next);
  }
  return {
    view,
    main,
    navigate,
    rememberScroll: () => {
      if (main.current) positions.current[view] = main.current.scrollTop;
    },
  };
}
