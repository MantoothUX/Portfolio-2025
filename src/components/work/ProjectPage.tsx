import { ReactNode, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Maximize2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Caption, isVideo, Project, projectPath, projects } from '../../lib/projects';
import Carousel from './Carousel';
import Lightbox from './Lightbox';
import { ProjectMedia, reducedMotion } from './ProjectMedia';
import './work.css';

/** Turns [text](url) and bare URLs into links. */
function rich(text: string): ReactNode[] {
  return text.split(/(\[[^\]]+\]\([^)]+\)|https?:\/\/\S+)/g).map((part, i) => {
    const md = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    const url = md ? md[2] : /^https?:/.test(part) ? part : null;
    if (!url) return part;
    return <a key={i} className="link" href={url} target="_blank" rel="noopener noreferrer">{md ? md[1] : 'View'}<ArrowUpRight size={16} aria-hidden="true" /></a>;
  });
}

function Prose({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) blocks.push(<Bullets key={blocks.length} items={bullets} />);
    bullets = [];
  };
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    if (line.startsWith('-')) bullets.push(line.slice(1).trim());
    else { flush(); blocks.push(<p key={blocks.length}>{rich(line)}</p>); }
  }
  flush();
  return <>{blocks}</>;
}

const Bullets = ({ items }: { items: string[] }) => <ul>{items.map((t) => <li key={t}>{rich(t)}</li>)}</ul>;
/** One item reads as a paragraph, several as a list. */
const Items = ({ items }: { items: string[] }) => (items.length === 1 ? <p>{rich(items[0])}</p> : <Bullets items={items} />);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="pg-section"><h2>{title}</h2><div className="pg-prose">{children}</div></section>;
}

/** The large image or video at the top of the page. */
function MainImage({ src, caption, fallbackAlt }: { src: string; caption?: Caption; fallbackAlt: string }) {
  const [enlarged, setEnlarged] = useState(false);
  const alt = caption?.title ?? fallbackAlt;
  return (
    <figure>
      {isVideo(src) ? (
        <div className="pg-shot pg-video"><video src={src} autoPlay={!reducedMotion()} loop muted playsInline controls aria-label={alt} /></div>
      ) : (
        <button type="button" className="pg-shot zoomable" aria-label={`Enlarge image: ${alt}`} onClick={() => setEnlarged(true)}>
          <img src={encodeURI(src)} alt={alt} />
          <span className="zoomable-hint" aria-hidden="true"><Maximize2 size={16} /></span>
        </button>
      )}
      {caption && <figcaption className="pg-note"><strong>{caption.title}</strong><span>{caption.text}</span></figcaption>}
      {enlarged && <Lightbox slides={[{ src, title: alt, text: caption?.text ?? '' }]} start={0} onClose={() => setEnlarged(false)} />}
    </figure>
  );
}

export default function ProjectPage({ project: p }: { project: Project }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    const siteTitle = document.title;
    document.title = `${p.title} | Josh Mantooth`;
    return () => { document.title = siteTitle; };
  }, [p]);

  const [hero, ...rest] = p.galleryImages?.length
    ? p.galleryImages
    : [isVideo(p.cloudflareModalR2Url) ? p.cloudflareModalR2Url! : p.modalImage || p.image];
  const next = projects[(projects.indexOf(p) + 1) % projects.length];
  // The marketing automations overview is kept in content.json but isn't shown.
  const overview = p.id === '2' ? undefined : p.overview;
  const [intro, ...points] = p.solutions ?? [];

  // The images show the solution, so they follow it, or follow the last section describing the work.
  const images = rest.length > 0 && (
    <div className="pg-shots">
      <Carousel label={`${p.title} images`} ratio={p.imageRatio ?? 1.6}
        slides={rest.map((src, i) => ({ src, ...(p.captions?.[i + 1] ?? { title: `Image ${i + 2}`, text: '' }) }))} />
      {p.galleryFooter && <p className="pg-foot">{p.galleryFooter.replace(/^\*/, '')}</p>}
    </div>
  );

  return (
    <article className="work pg max-w-7xl mx-auto px-4 sm:px-6 md:px-8 lg:px-12 pt-8 pb-40">
      <Link className="pg-back" to="/work"><ArrowLeft size={18} aria-hidden="true" />All work</Link>
      <header>
        <h1 ref={heading} tabIndex={-1}>{p.title}</h1>
        <p className="pg-lede">{p.description}</p>
        <dl>
          <div><dt>Company</dt><dd>{p.company}</dd></div>
          <div><dt>Role</dt><dd>{p.role}</dd></div>
          <div><dt>Year</dt><dd>{p.year}</dd></div>
        </dl>
      </header>
      <MainImage src={hero} caption={p.captions?.[0]} fallbackAlt={`${p.title}, main image`} />

      {overview && (
        <Section title="Overview">
          <Prose text={overview} />
          {p.externalUrl && <a className="pg-button" href={p.externalUrl} target="_blank" rel="noopener noreferrer">Play the game<ArrowUpRight size={18} aria-hidden="true" /></a>}
        </Section>
      )}
      {!!p.challenges?.length && <Section title="Challenges"><Items items={p.challenges} /></Section>}
      {intro && <Section title="Solution"><Prose text={intro} />{points.length > 0 && <Bullets items={points} />}</Section>}
      {intro && images}
      {!!p.features?.length && <Section title="Key features"><Items items={p.features} /></Section>}
      {p.process && <Section title="How I built it"><Prose text={p.process} /></Section>}
      {p.growthAndEvolution && <Section title="Growth and evolution"><Prose text={p.growthAndEvolution} /></Section>}
      {!!p.highlights?.length && <Section title="Highlights"><Items items={p.highlights} /></Section>}
      {!intro && images}
      {!!p.outcomes?.length && <Section title="Outcomes"><Items items={p.outcomes} /></Section>}
      {!!p.toolsUsed?.length && <Section title="Tools used"><Items items={p.toolsUsed} /></Section>}

      <Link className="pg-next" to={projectPath(next)}>
        <div>
          <span className="meta">Next project</span>
          <h2>{next.title}</h2>
          <span className="meta">{next.company} · {next.year}</span>
        </div>
        <div className="frame"><ProjectMedia project={next} /></div>
      </Link>
    </article>
  );
}
