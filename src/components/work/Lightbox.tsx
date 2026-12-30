import { KeyboardEvent, MouseEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Slide } from './Carousel';

/**
 * Shows an image on the whole screen. Clicking it switches between fitting the screen and zoomed in.
 * Phones start zoomed in, because fitting a wide screenshot there would make it no bigger than on the page.
 */
export default function Lightbox({ slides, start, onClose }: { slides: Slide[]; start: number; onClose: (index: number) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(start);
  const [zoomed, setZoomed] = useState(() => window.innerWidth < 700);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const focus = useRef({ x: 0, y: 0.5 }); // The point to keep in view when zooming, as a share of the image
  const slide = slides[index];

  useEffect(() => {
    const el = dialog.current!;
    if (!el.open) el.showModal();
  }, []);

  const measure = useCallback(() => {
    const el = view.current;
    if (!el || !natural) return;
    const across = el.clientWidth / natural.w;
    const down = el.clientHeight / natural.h;
    const fit = Math.min(across, down);
    const scale = zoomed ? Math.max(across, down, fit * 1.8) : fit;
    setSize({ width: Math.floor(natural.w * scale), height: Math.floor(natural.h * scale) });
  }, [natural, zoomed]);
  useLayoutEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);
  useLayoutEffect(() => {
    const el = view.current;
    if (!el || !size) return;
    el.scrollLeft = focus.current.x * size.width - el.clientWidth / 2;
    el.scrollTop = focus.current.y * size.height - el.clientHeight / 2;
  }, [size]);

  const show = (i: number) => {
    if (i < 0 || i >= slides.length) return;
    focus.current = { x: 0, y: 0.5 };
    setNatural(null);
    setSize(null);
    setIndex(i);
  };
  const toggleZoom = (e: MouseEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    // A keyboard press has no pointer position, so it zooms on the middle.
    focus.current = e.detail === 0 ? { x: 0.5, y: 0.5 } : { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
    setZoomed((z) => !z);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation(); // Keeps the walkthrough behind from moving too
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(index - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); show(index + 1); }
  };

  return (
    <dialog ref={dialog} className="lb" aria-label={slide.title} onClose={() => onClose(index)} onKeyDown={onKeyDown}>
      <div className="lb-top">
        <span aria-live="polite">{slides.length > 1 && `${index + 1} of ${slides.length}`}</span>
        <button type="button" className="lb-icon" aria-label="Close" onClick={() => dialog.current?.close()}><X size={22} /></button>
      </div>
      <div className="lb-view" ref={view} onClick={(e) => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
        <button type="button" data-zoomed={zoomed || undefined} aria-label={zoomed ? 'Zoom out' : 'Zoom in'} onClick={toggleZoom} style={size ?? { visibility: 'hidden' }}>
          <img key={slide.src} src={encodeURI(slide.src)} alt={slide.title} draggable={false} onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        </button>
      </div>
      <div className="lb-bottom">
        <p><strong>{slide.title}</strong><span>{slide.text}</span></p>
        {slides.length > 1 && (
          <div>
            <button type="button" className="lb-icon" aria-label="Previous image" disabled={index === 0} onClick={() => show(index - 1)}><ChevronLeft size={22} /></button>
            <button type="button" className="lb-icon" aria-label="Next image" disabled={index === slides.length - 1} onClick={() => show(index + 1)}><ChevronRight size={22} /></button>
          </div>
        )}
      </div>
    </dialog>
  );
}
