import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent, type TouchEvent, type TransitionEvent } from 'react';

type Phase = 'idle' | 'dragging' | 'settling';
type Navigation = 'next' | 'previous' | null;
interface Options {
  next: () => void;
  previous: () => void;
  flip: () => void;
  canGoPrevious: boolean;
  resetKey: string;
}
interface Gesture { id: number; x: number; y: number; vertical: boolean }
const DURATION = 360;
export const CARD_GAP = 16;

export function useCardSwipe(options: Options) {
  const callbacks = useRef(options); callbacks.current = options;
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressTap = useRef(false);
  const pending = useRef<Navigation>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = useRef<{ x: number; phase: Phase }>({ x: 0, phase: 'idle' });
  const [motion, setMotion] = useState(current.current);
  const cancelFrame = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  const move = useCallback((x: number, phase: Phase) => {
    if (current.current.x === x && current.current.phase === phase) return;
    const previousPhase = current.current.phase;
    current.current = { x, phase };
    if (phase === 'dragging') {
      if (frame.current === null) frame.current = requestAnimationFrame(() => {
        frame.current = null;
        if (trackRef.current && current.current.phase === 'dragging') trackRef.current.style.transform = `translate3d(${current.current.x}px, 0, 0)`;
      });
      // React only handles phase changes, not every touch sample.
      if (previousPhase !== phase) setMotion(current.current);
    } else {
      cancelFrame(); setMotion(current.current);
    }
  }, [cancelFrame]);
  useLayoutEffect(() => {
    // Synchronize reset/settle positions with the new card before painting it.
    if (trackRef.current) trackRef.current.style.transform = `translate3d(${current.current.x}px, 0, 0)`;
  });
  const flushDrag = () => {
    cancelFrame();
    const track = trackRef.current;
    if (!track || current.current.phase !== 'dragging') return;
    track.style.transform = `translate3d(${current.current.x}px, 0, 0)`;
    // Commit the latest finger position once, at release, before transitioning.
    track.getBoundingClientRect();
  };
  const reset = useCallback(() => {
    cancelFrame();
    clearTimeout(timer.current); pending.current = null; gesture.current = null;
    move(0, 'idle');
  }, [move, cancelFrame]);
  const finish = useCallback(() => {
    if (current.current.phase !== 'settling') return;
    const navigation = pending.current;
    clearTimeout(timer.current); pending.current = null;
    move(0, 'idle');
    if (navigation) callbacks.current[navigation]();
  }, [move]);
  const settle = (x: number, navigation: Navigation) => {
    gesture.current = null;
    clearTimeout(timer.current);
    flushDrag();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      pending.current = null; move(0, 'idle');
      if (navigation) callbacks.current[navigation]();
      return;
    }
    if (!navigation && current.current.x === 0) { reset(); return; }
    pending.current = navigation;
    move(x, 'settling');
    // Also settle if a transition is interrupted or its event is not delivered.
    timer.current = setTimeout(finish, DURATION + 80);
  };
  useLayoutEffect(() => {
    reset();
    return () => { clearTimeout(timer.current); cancelFrame(); gesture.current = null; pending.current = null; };
  }, [options.resetKey, reset, cancelFrame]);
  useLayoutEffect(() => {
    window.addEventListener('resize', reset);
    return () => window.removeEventListener('resize', reset);
  }, [reset]);

  const onTouchStart = (event: TouchEvent<HTMLButtonElement>) => {
    if (current.current.phase === 'settling') { suppressTap.current = true; return; }
    suppressTap.current = event.touches.length !== 1;
    if (event.touches.length !== 1) { settle(0, null); return; }
    const touch = event.touches[0];
    gesture.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY, vertical: false };
  };
  const onTouchMove = (event: TouchEvent<HTMLButtonElement>) => {
    const start = gesture.current;
    if (!start) return;
    if (event.touches.length !== 1) { suppressTap.current = true; settle(0, null); return; }
    const touch = Array.from(event.touches).find(t => t.identifier === start.id);
    if (!touch) return;
    const dx = touch.clientX - start.x; const dy = touch.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= 10) suppressTap.current = true;
    if (Math.abs(dy) >= 10 && Math.abs(dy) > Math.abs(dx)) start.vertical = true;
    if (start.vertical) { move(0, 'idle'); return; }
    if (Math.abs(dx) >= 10) move(dx > 0 && !callbacks.current.canGoPrevious ? dx * 0.25 : dx, 'dragging');
  };
  const onTouchEnd = (event: TouchEvent<HTMLButtonElement>) => {
    const start = gesture.current; gesture.current = null;
    if (!start) return;
    const touch = Array.from(event.changedTouches).find(t => t.identifier === start.id);
    if (!touch || event.touches.length) { suppressTap.current = true; settle(0, null); return; }
    const dx = touch.clientX - start.x; const dy = touch.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= 10) suppressTap.current = true;
    if (start.vertical || Math.abs(dx) < 60 || Math.abs(dx) <= Math.abs(dy) * 1.3 || (dx > 0 && !callbacks.current.canGoPrevious)) {
      settle(0, null); return;
    }
    const width = containerRef.current?.clientWidth || event.currentTarget.clientWidth;
    settle((dx < 0 ? -1 : 1) * (width + CARD_GAP), dx < 0 ? 'next' : 'previous');
  };
  const onTouchCancel = () => { suppressTap.current = true; settle(0, null); };
  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (current.current.phase !== 'idle' || (suppressTap.current && event.detail !== 0)) {
      if (event.detail !== 0) suppressTap.current = false;
      return;
    }
    callbacks.current.flip();
  };
  const onTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && event.propertyName === 'transform') finish();
  };
  return { containerRef, trackRef, motion, onTransitionEnd, handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel, onClick } };
}
