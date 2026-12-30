import { CSSProperties, KeyboardEvent, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react';
import { useSnapTrack } from '../../hooks/use-snap-track';
import type { Caption } from '../../lib/projects';
import Lightbox from './Lightbox';

export type Slide = { src: string } & Caption;

/** Swipeable images with helper text: a list of steps beside the image, or one caption below it on narrow screens. */
export default function Carousel({ slides, ratio, label }: { slides: Slide[]; ratio: number; label: string }) {
  const { track, active, onScroll, go } = useSnapTrack(slides.length);
  const [enlarged, setEnlarged] = useState<number | null>(null);

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    go(active + (e.key === 'ArrowRight' ? 1 : -1));
  };

  return (
    <div className="car" role="group" aria-roledescription="carousel" aria-label={label} style={{ '--ratio': ratio } as CSSProperties} onKeyDown={onKey}>
      <div className="car-layout">
        <ol className="car-steps">
          {slides.map((s, i) => (
            <li key={s.src}>
              <button type="button" aria-current={i === active ? 'true' : undefined} onClick={() => go(i)}>
                <strong>{s.title}</strong>
                <span className="car-reveal"><span>{s.text}</span></span>
              </button>
            </li>
          ))}
        </ol>
        <ul className="car-track" ref={track} onScroll={onScroll} tabIndex={0} aria-label="Images. Use the arrow keys to move.">
          {slides.map((s, i) => (
            <li key={s.src}>
              <button type="button" className="car-shot zoomable" aria-label={`Enlarge image: ${s.title}`} tabIndex={i === active ? 0 : -1} onClick={() => setEnlarged(i)}>
                <img src={encodeURI(s.src)} alt={s.title} loading={i < 2 ? 'eager' : 'lazy'} draggable={false} />
                <span className="zoomable-hint" aria-hidden="true"><Maximize2 size={16} /></span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {/* Every caption takes up space, so the page below never jumps as the text changes. */}
      <div className="car-bar">
        <div className="car-captions">
          {slides.map((s, i) => <p key={s.src} data-active={i === active || undefined} aria-hidden={i !== active}><strong>{s.title}</strong><span>{s.text}</span></p>)}
        </div>
        <div className="car-controls">
          <button type="button" aria-label="Previous image" disabled={active === 0} onClick={() => go(active - 1)}><ChevronLeft size={20} /></button>
          <span className="meta">{active + 1} of {slides.length}</span>
          <button type="button" aria-label="Next image" disabled={active === slides.length - 1} onClick={() => go(active + 1)}><ChevronRight size={20} /></button>
        </div>
      </div>
      {enlarged !== null && <Lightbox slides={slides} start={enlarged} onClose={(i) => { setEnlarged(null); go(i, true); }} />}
    </div>
  );
}
