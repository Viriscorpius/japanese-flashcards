import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';

interface Options {
  container: RefObject<HTMLElement | null>;
  enabled: boolean;
  ids: string[];
  save: (ids: string[]) => Promise<void>;
  onError: (error: unknown) => void;
}
interface Drag {
  id: string; target: string | null; width: number; height: number;
}
interface Gesture {
  id: string; pointer: number | 'mouse'; active: boolean;
  startX: number; startY: number; x: number; y: number;
  offsetX: number; offsetY: number; width: number; height: number;
}
const HOLD_MS = 450;

export function useDeckReorder(options: Options) {
  const latest = useRef(options); latest.current = options;
  const preview = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announcement, announce] = useState('');
  const gesture = useRef<Gesture | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const frame = useRef<number | null>(null);
  const suppressClickUntil = useRef(0);
  const idsKey = JSON.stringify(options.ids);
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const pending = useRef(false);
  const positions = useRef<Map<string, { x: number; y: number }> | null>(null);
  const slots = useRef<Array<{ x: number; y: number; width: number; height: number }>>([]);
  const animations = useRef(new Map<string, Animation>());
  const previewTarget = useRef<string | null>(null);
  const rememberPositions = () => {
    const measured = new Map<string, { x: number; y: number }>();
    latest.current.container.current?.querySelectorAll<HTMLElement>('.deck[data-deck-id]').forEach(card => {
      const rect = card.getBoundingClientRect();
      measured.set(card.dataset.deckId!, { x: rect.x, y: rect.y });
    });
    positions.current = measured;
  };
  const save = (ids: string[], position: number) => {
    pending.current = true;
    setPendingOrder(ids);
    void latest.current.save(ids).then(() => announce(`Deck moved to position ${position + 1}.`)).catch(error => {
      rememberPositions();
      pending.current = false;
      setPendingOrder(null);
      latest.current.onError(error);
    });
  };
  useLayoutEffect(() => {
    // Keep the preview until the saved database order reaches the live query.
    pending.current = false;
    setPendingOrder(null);
  }, [idsKey]);
  useLayoutEffect(() => {
    const before = positions.current;
    positions.current = null;
    if (before) {
      animations.current.forEach(animation => animation.cancel());
      animations.current.clear();
    }
    const container = options.container.current;
    const cards = container?.querySelectorAll<HTMLElement>('.deck[data-deck-id]');
    const measured = Array.from(cards || []).map(card => {
      const bounds = card.getBoundingClientRect();
      const transform = getComputedStyle(card).transform;
      const matrix = transform === 'none' ? null : new DOMMatrixReadOnly(transform);
      return { card, rect: { x: bounds.x - (matrix?.m41 || 0), y: bounds.y - (matrix?.m42 || 0), width: bounds.width, height: bounds.height } };
    });
    // Hit-test settled layout slots, not moving card identities, to avoid oscillation.
    slots.current = measured.map(({ rect }) => ({ x: rect.x, y: rect.y + (container?.scrollTop || 0), width: rect.width, height: rect.height }));
    if (!before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    measured.forEach(({ card, rect }) => {
      const id = card.dataset.deckId!, previous = before.get(id);
      if (!previous || id === drag?.id) return;
      const x = previous.x - rect.x, y = previous.y - rect.y;
      if (Math.abs(x) < .5 && Math.abs(y) < .5) return;
      const animation = card.animate([{ transform: `translate3d(${x}px,${y}px,0)` }, { transform: 'translate3d(0,0,0)' }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
      animations.current.set(id, animation);
      animation.onfinish = () => { if (animations.current.get(id) === animation) animations.current.delete(id); };
    });
  }, [drag?.id, drag?.target, idsKey, pendingOrder, options.enabled]);
  useEffect(() => () => { animations.current.forEach(animation => animation.cancel()); }, []);

  useEffect(() => {
    if (!options.enabled) return;
    let lastFrame = 0;
    const reset = () => {
      clearTimeout(timer.current);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      if (gesture.current?.active) rememberPositions();
      gesture.current = null;
      previewTarget.current = null;
      document.documentElement.classList.remove('deck-reordering');
      setDrag(null);
    };
    const cancel = () => {
      if (gesture.current?.active) { suppressClickUntil.current = Date.now() + 600; announce('Reordering cancelled.'); }
      reset();
    };
    const targetAt = (g: Gesture) => {
      const container = latest.current.container.current;
      if (!container) return null;
      const bounds = container.getBoundingClientRect();
      if (g.x < bounds.left || g.x > bounds.right || g.y < bounds.top || g.y > bounds.bottom) return null;
      let closest: string | null = null;
      let distance = Infinity;
      slots.current.forEach((slot, index) => {
        const value = (g.x - slot.x - slot.width / 2) ** 2 + (g.y - (slot.y - container.scrollTop) - slot.height / 2) ** 2;
        if (value < distance) { distance = value; closest = latest.current.ids[index] || null; }
      });
      return closest;
    };
    const paint = (time: number) => {
      const g = gesture.current;
      if (!g?.active) return;
      const elapsed = lastFrame ? Math.min(time - lastFrame, 32) : 16;
      lastFrame = time;
      const container = latest.current.container.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        if (g.x >= rect.left && g.x <= rect.right && g.y >= rect.top && g.y <= rect.bottom) {
          const edge = Math.min(56, rect.height / 4);
          const speed = g.y < rect.top + edge ? -(1 - (g.y - rect.top) / edge) : g.y > rect.bottom - edge ? 1 - (rect.bottom - g.y) / edge : 0;
          container.scrollTop += speed * elapsed * .65;
        }
      }
      if (preview.current) preview.current.style.transform = `translate3d(${g.x - g.offsetX}px,${g.y - g.offsetY}px,0)`;
      const next = targetAt(g);
      if (previewTarget.current !== next) {
        rememberPositions();
        previewTarget.current = next;
        setDrag(current => current && { ...current, target: next });
      }
      frame.current = requestAnimationFrame(paint);
    };
    const start = (target: EventTarget | null, x: number, y: number, pointer: Gesture['pointer']) => {
      if (pending.current) return;
      if (!(target instanceof Element) || !latest.current.container.current?.contains(target)) return;
      if (target.closest('details,a,input,select,textarea') || target.closest('button:not(.deck-name)')) return;
      const card = target.closest<HTMLElement>('.deck[data-deck-id]');
      if (!card) return;
      suppressClickUntil.current = 0;
      const rect = card.getBoundingClientRect();
      const g: Gesture = { id: card.dataset.deckId!, pointer, active: false, x, y, startX: x, startY: y, offsetX: x - rect.x, offsetY: y - rect.y, width: rect.width, height: rect.height };
      gesture.current = g;
      timer.current = setTimeout(() => {
        if (gesture.current !== g) return;
        g.active = true;
        latest.current.container.current?.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(menu => { menu.open = false; });
        document.documentElement.classList.add('deck-reordering');
        rememberPositions();
        previewTarget.current = g.id;
        setDrag({ id: g.id, target: g.id, width: g.width, height: g.height });
        announce('Deck lifted. Drag to a new position, then release to save.');
        frame.current = requestAnimationFrame(paint);
      }, HOLD_MS);
    };
    const move = (x: number, y: number, event: Event) => {
      const g = gesture.current;
      if (!g) return;
      g.x = x; g.y = y;
      if (g.active) { if (event.cancelable) event.preventDefault(); }
      else if (Math.hypot(x - g.startX, y - g.startY) > 8) reset();
    };
    const finish = () => {
      const g = gesture.current;
      if (g?.active) {
        suppressClickUntil.current = Date.now() + 600;
        const target = targetAt(g);
        const ids = [...latest.current.ids];
        const from = ids.indexOf(g.id), to = target ? ids.indexOf(target) : -1;
        if (from >= 0 && to >= 0 && from !== to) {
          ids.splice(from, 1); ids.splice(to, 0, g.id);
          save(ids, to);
        } else announce('Deck order unchanged.');
      }
      reset();
    };
    const touchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) { cancel(); return; }
      const t = event.touches[0];
      start(event.target, t.clientX, t.clientY, t.identifier);
    };
    const touchMove = (event: TouchEvent) => {
      if (event.touches.length !== 1) { cancel(); return; }
      const t = Array.from(event.touches).find(t => t.identifier === gesture.current?.pointer);
      if (t) move(t.clientX, t.clientY, event);
    };
    const touchEnd = (event: TouchEvent) => {
      const t = Array.from(event.changedTouches).find(t => t.identifier === gesture.current?.pointer);
      if (t) { if (gesture.current) { gesture.current.x = t.clientX; gesture.current.y = t.clientY; } finish(); }
    };
    const mouseStart = (event: MouseEvent) => { if (event.button === 0 && !gesture.current && Date.now() >= suppressClickUntil.current) start(event.target, event.clientX, event.clientY, 'mouse'); };
    const mouseMove = (event: MouseEvent) => { if (gesture.current?.pointer === 'mouse') move(event.clientX, event.clientY, event); };
    const mouseEnd = () => { if (gesture.current?.pointer === 'mouse') finish(); };
    const suppressClick = (event: MouseEvent) => {
      if (Date.now() < suppressClickUntil.current && latest.current.container.current?.contains(event.target as Node)) { event.preventDefault(); event.stopImmediatePropagation(); suppressClickUntil.current = 0; }
    };
    const contextMenu = (event: Event) => {
      if (gesture.current || (event.target instanceof Element && event.target.closest('.deck-name'))) event.preventDefault();
    };
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape' && gesture.current) { event.preventDefault(); cancel(); } };
    const hidden = () => { if (document.hidden) cancel(); };
    document.addEventListener('touchstart', touchStart, { passive: true });
    document.addEventListener('touchmove', touchMove, { passive: false });
    document.addEventListener('touchend', touchEnd);
    document.addEventListener('touchcancel', cancel);
    document.addEventListener('mousedown', mouseStart);
    document.addEventListener('mousemove', mouseMove);
    document.addEventListener('mouseup', mouseEnd);
    document.addEventListener('click', suppressClick, true);
    document.addEventListener('contextmenu', contextMenu);
    document.addEventListener('keydown', escape);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('blur', cancel);
    window.addEventListener('resize', cancel);
    return () => {
      cancel();
      document.removeEventListener('touchstart', touchStart);
      document.removeEventListener('touchmove', touchMove);
      document.removeEventListener('touchend', touchEnd);
      document.removeEventListener('touchcancel', cancel);
      document.removeEventListener('mousedown', mouseStart);
      document.removeEventListener('mousemove', mouseMove);
      document.removeEventListener('mouseup', mouseEnd);
      document.removeEventListener('click', suppressClick, true);
      document.removeEventListener('contextmenu', contextMenu);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('resize', cancel);
    };
  }, [options.enabled, idsKey]);

  const keyDown = (event: KeyboardEvent, id: string) => {
    if (pending.current || !latest.current.enabled || !event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const ids = [...latest.current.ids];
    const from = ids.indexOf(id), to = from + (event.key === 'ArrowUp' ? -1 : 1);
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(from, 1); ids.splice(to, 0, id);
    rememberPositions(); save(ids, to);
  };
  const order = [...(pendingOrder || options.ids)];
  if (drag?.target) {
    const from = order.indexOf(drag.id), to = order.indexOf(drag.target);
    if (from >= 0 && to >= 0) { order.splice(from, 1); order.splice(to, 0, drag.id); }
  }
  return { drag, preview, announcement, keyDown, order, saving: pendingOrder !== null };
}
