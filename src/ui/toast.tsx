import { useSyncExternalStore } from 'react';

interface Toast { id: number; text: string }

let toasts: Toast[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };

/** Shows a short message at the bottom of the window. */
export function toast(text: string, ms = 3500) {
  const id = nextId++;
  toasts = [...toasts, { id, text }];
  emit();
  setTimeout(() => { toasts = toasts.filter((t) => t.id !== id); emit(); }, ms);
}

export function ToastHost() {
  const list = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => toasts);
  return <div className="toast-stack">{list.map((t) => <div key={t.id} className="toast">{t.text}</div>)}</div>;
}
