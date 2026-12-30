'use client';

import { useState, useRef, useLayoutEffect, type KeyboardEvent, type PointerEvent } from 'react';
import { 
  Search, 
  FileText, 
  Zap, 
  LayoutTemplate, 
  SlidersHorizontal, 
  Wrench, 
  Megaphone,
  ChevronLeft,
  ChevronRight,
  X
} from 'lucide-react';
import { useSnapTrack } from '../hooks/use-snap-track';
import './process-cards.css';

// Process card data with front and back content
const processCards = [
  {
    id: 1,
    title: 'Uncover problems',
    icon: Search,
    backContent: {
      heading: 'Discovery & Research',
      description: 'I analyze existing experiences, user needs, business goals, and competitive context to surface problems worth solving.',
      methods: ['Product teardowns', 'User interviews', 'Feedback analysis', 'UX heuristic audits', 'Competitive analysis']
    }
  },
  {
    id: 2,
    title: 'Synthesize and define',
    icon: FileText,
    backContent: {
      heading: 'Analysis & Framing',
      description: 'I transform research into actionable insights. By identifying patterns and prioritizing opportunities, I craft problem statements and experience principles that guide design decisions.',
      methods: ['Synthesis', 'Problem framing', 'Narrative writing', 'Experience principles']
    }
  },
  {
    id: 3,
    title: 'Brainstorm',
    icon: Zap,
    backContent: {
      heading: 'Ideation & Architecture',
      description: 'I explore the solution space through systems thinking, rapid ideation and collaborative design workshops.\n\nCollaborative brainstorms yield low fidelity solutions, user journeys and system diagrams that help align teams before investing in high-fidelity design.',
      methods: ['Journey mapping', 'Collaborative brainstorming', 'User flows', 'Concept sketching']
    }
  },
  {
    id: 4,
    title: ['Prototype.', 'Refine.', 'Align.'],
    icon: LayoutTemplate,
    backContent: {
      heading: 'Iteration & Validation',
      description: 'I bring ideas to life through prototypes through the design process. Each iteration is an opportunity to learn, refine, and build alignment with stakeholders.\n\nI also enjoy running team critiques and upleveling critique culture across the product organization.',
      methods: ['Rapid prototyping', 'Design critiques', 'Usability testing', 'Stakeholder reviews']
    }
  },
  {
    id: 5,
    title: 'Right-size the work',
    icon: SlidersHorizontal,
    backContent: {
      heading: 'Scoping & Prioritization',
      description: 'I balance ambition with pragmatism. By understanding constraints and trade-offs, I help teams ship meaningful improvements without getting stuck in perfection.',
      methods: ['Effort/impact analysis', 'MVP definition', 'Phased roadmaps', 'Technical feasibility']
    }
  },
  {
    id: 6,
    title: ['Build.', 'Test.', 'Ship.'],
    icon: Wrench,
    backContent: {
      heading: 'Execution & Delivery',
      description: 'I partner closely with engineering through implementation and even ship code (when they\'ll let me). QA testing, edge case handling, and attention to detail ensure we ship experiences users love.\n\nI also partner with product marketing to ensure clear communication of product releases to users.',
      methods: ['Dev handoff', 'Experience QA', 'Edge case design', 'Launch support', 'Marketing comms strategy']
    }
  },
  {
    id: 7,
    title: 'Share broadly at every stage',
    icon: Megaphone,
    backContent: {
      heading: 'Communication & Advocacy',
      description: 'I believe in open, transparent design. Sharing work early and often builds trust, gathers feedback, and creates advocates for design across the organization.\n\nI tailor demos and presentations for specific audiences, from SLT reviews to cross-team demos.',
      methods: ['Async videos', 'Code prototypes', 'Presentation design', 'Cross-team demos']
    }
  }
];

const titleOf = (card: typeof processCards[0]) => (Array.isArray(card.title) ? card.title.join(' ') : card.title);

/**
 * The open cards: one row that snaps to a card at a time, with the neighbors showing at the edges.
 * Move with a touch or trackpad swipe, a mouse drag, the arrow buttons or the arrow keys.
 */
function OpenCards({ start, onClose }: { start: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { track, active, onScroll, go } = useSnapTrack(processCards.length, start);
  const mouse = useRef({ down: false, x: 0, left: 0, from: 0, moved: false });

  useLayoutEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal();
    go(start, true);
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    go(active + (e.key === 'ArrowRight' ? 1 : -1));
  };

  // Touch and trackpads scroll the row themselves. A mouse can't, so dragging is added for it.
  const onPointerDown = (e: PointerEvent) => {
    mouse.current.moved = false;
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    mouse.current = { down: true, x: e.clientX, left: track.current!.scrollLeft, from: active, moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const m = mouse.current;
    if (!m.down) return;
    const by = e.clientX - m.x;
    if (!m.moved && Math.abs(by) < 6) return;
    if (!m.moved) {
      m.moved = true;
      track.current!.setPointerCapture(e.pointerId);
      track.current!.dataset.dragging = '';
    }
    track.current!.scrollLeft = m.left - by;
  };
  const onPointerUp = (e: PointerEvent) => {
    const m = mouse.current;
    if (!m.down) return;
    m.down = false;
    if (!m.moved) return;
    const by = e.clientX - m.x;
    go(Math.abs(by) > 60 ? m.from + (by < 0 ? 1 : -1) : m.from);
    // Snapping comes back once the row has settled, so it doesn't jump.
    setTimeout(() => { if (track.current && !m.down) delete track.current.dataset.dragging; }, 500);
  };

  return (
    <dialog ref={dialog} className="pc-open" aria-label="Process" onClose={onClose} onKeyDown={onKeyDown}>
      <ul
        className="pc-track"
        ref={track}
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={(e) => {
          if (mouse.current.moved) return; // That was a drag
          const slide = (e.target as HTMLElement).closest('li');
          const onCard = (e.target as HTMLElement).closest('.pc-sheet');
          if (!onCard) dialog.current?.close();
          else if (slide) go([...track.current!.children].indexOf(slide));
        }}
      >
        {processCards.map((card, i) => {
          const Icon = card.icon;
          return (
            <li key={card.id} data-active={i === active || undefined} aria-hidden={i !== active || undefined}>
              <div className="pc-sheet">
                <div className="pc-sheet-top">
                  <span className="pc-icon pc-icon-large"><Icon className="w-8 h-8" strokeWidth={1.5} /></span>
                  <button type="button" className="pc-round" aria-label="Close" tabIndex={i === active ? 0 : -1} onClick={() => dialog.current?.close()}><X size={20} /></button>
                </div>
                <h3 className="pc-title">{titleOf(card)}</h3>
                <p className="pc-text">{card.backContent.description}</p>
                <ul className="pc-methods">
                  {card.backContent.methods.map((method) => <li key={method}>{method}</li>)}
                </ul>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="pc-controls">
        <button type="button" className="pc-round" aria-label="Previous card" disabled={active === 0} onClick={() => go(active - 1)}><ChevronLeft size={22} /></button>
        <button type="button" className="pc-round" aria-label="Next card" disabled={active === processCards.length - 1} onClick={() => go(active + 1)}><ChevronRight size={22} /></button>
      </div>
      <p className="sr-only" aria-live="polite">{titleOf(processCards[active])}, {active + 1} of {processCards.length}</p>
    </dialog>
  );
}

export function ProcessCards() {
  const [opened, setOpened] = useState<number | null>(null);

  return (
    <section className="pg-section">
      <h2>Process</h2>
      <ol className="pc-list">
        {processCards.map((card, i) => {
          const Icon = card.icon;
          return (
            <li key={card.id}>
              <button type="button" className="pc-row" onClick={() => setOpened(i)}>
                <span className="pc-icon"><Icon size={22} strokeWidth={1.5} /></span>
                <span className="type-row">{titleOf(card)}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {opened !== null && <OpenCards start={opened} onClose={() => setOpened(null)} />}
    </section>
  );
}

export default ProcessCards;
