import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
export const views = [
  { id: 'workflows', label: 'Workflows' }, { id: 'agents', label: 'Agents' },
  { id: 'agent-room', label: 'Agent Room' }, { id: 'workspace', label: 'Workspace' },
  { id: 'changes', label: 'Changes' }, { id: 'git', label: 'Git' },
  { id: 'preview', label: 'Preview' }, { id: 'verification', label: 'Verification' },
  { id: 'logs', label: 'Logs' }, { id: 'settings', label: 'Settings' },
] as const;
type View = typeof views[number]['id'];
function currentView(): View {
  const value = window.location.hash.replace(/^#\/?/, '');
  const legacy: Record<string, View> = { main: 'agent-room', configuration: 'settings', history: 'logs' };
  return views.find(item => item.id === value)?.id ?? (Object.hasOwn(legacy, value) ? legacy[value]! : 'agent-room');
}
export function useNavigation() {
  const [view, setView] = useState<View>(currentView);
  const main = useRef<HTMLElement>(null), positions = useRef<Partial<Record<View, number>>>({});
  useEffect(() => {
    const update = () => setView(currentView());
    window.addEventListener('hashchange', update); window.addEventListener('popstate', update);
    return () => { window.removeEventListener('hashchange', update); window.removeEventListener('popstate', update); };
  }, []);
  useLayoutEffect(() => {
    document.title = `THALA · ${views.find(item => item.id === view)!.label}`;
    if (main.current) { main.current.scrollTop = positions.current[view] ?? 0; main.current.focus({ preventScroll: true }); }
  }, [view]);
  function navigate(event: MouseEvent<HTMLAnchorElement>, next: View) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (next === view) return;
    if (main.current) positions.current[view] = main.current.scrollTop;
    window.history.pushState(null, '', `#/${next}`); setView(next);
  }
  return { view, main, navigate, rememberScroll: () => { if (main.current) positions.current[view] = main.current.scrollTop; } };
}
