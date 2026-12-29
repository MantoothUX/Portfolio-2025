import { useRef, useState } from 'react';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Drives a row that scrolls sideways and snaps to one item at a time, so touch and trackpad swipes work natively. */
export function useSnapTrack(count: number, start = 0) {
  const track = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(start);

  const stops = () => {
    const el = track.current!;
    const items = [...el.children] as HTMLElement[];
    const max = el.scrollWidth - el.clientWidth;
    return items.map((item) => Math.min(max, item.offsetLeft - items[0].offsetLeft));
  };
  const nearest = (x: number) => {
    const at = stops();
    return at.reduce((best, stop, i) => (Math.abs(stop - x) < Math.abs(at[best] - x) ? i : best), 0);
  };
  const onScroll = () => setActive(nearest(track.current!.scrollLeft));
  const go = (i: number, instant = false) => {
    const next = Math.min(count - 1, Math.max(0, i));
    track.current!.scrollTo({ left: stops()[next], behavior: instant || reducedMotion() ? 'instant' : 'smooth' });
  };

  return { track, active, onScroll, go };
}
