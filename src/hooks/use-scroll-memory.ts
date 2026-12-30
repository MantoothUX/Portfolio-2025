import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const positions = new Map<string, number>();

/** New pages start at the top. Back and Forward return to where you were. */
export function useScrollMemory() {
  const { key } = useLocation();
  const type = useNavigationType();

  useLayoutEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    window.scrollTo(0, type === 'POP' ? positions.get(key) ?? 0 : 0);
    const remember = () => positions.set(key, window.scrollY);
    window.addEventListener('scroll', remember, { passive: true });
    return () => {
      window.removeEventListener('scroll', remember);
      history.scrollRestoration = previous;
    };
    // `type` belongs to this `key`, so it doesn't need to run the effect again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
