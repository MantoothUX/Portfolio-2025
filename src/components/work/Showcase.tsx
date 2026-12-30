import { useState } from 'react';
import { Link } from 'react-router-dom';
import { blurb, Project, projectPath } from '../../lib/projects';
import { ProjectMedia } from './ProjectMedia';

// Companies with their own filter, newest first. Everyone else goes under "Earlier work".
const EARLIER = 'Earlier work';
const GROUPS = ['PayPal', 'Shopify', 'Personal', EARLIER];
const groupOf = (p: Project) => (p.category && GROUPS.includes(p.category) ? p.category : EARLIER);

/** Dates, shown only for earlier work. */
const Meta = ({ p }: { p: Project }) => (groupOf(p) === EARLIER ? <p className="meta">{p.year}</p> : null);

function Lead({ p }: { p: Project }) {
  return (
    <Link to={projectPath(p)} className="show-lead">
      <div className="frame"><ProjectMedia project={p} eager /></div>
      <div>
        <Meta p={p} />
        <h2>{p.title}</h2>
        <p className="blurb">{blurb(p)}</p>
        <p className="role">{p.role}</p>
      </div>
    </Link>
  );
}

function Pairs({ items }: { items: Project[] }) {
  if (!items.length) return null;
  return (
    <div className="show-pair">
      {items.map((p) => (
        <Link key={p.id} to={projectPath(p)}>
          <div className="frame"><ProjectMedia project={p} eager /></div>
          <Meta p={p} />
          <h2>{p.title}</h2>
          <p className="blurb">{blurb(p)}</p>
        </Link>
      ))}
    </div>
  );
}

function Everything({ projects }: { projects: Project[] }) {
  // Featured projects first, by number. Any empty spot is filled by the next project in order.
  const chosen = projects.filter((p) => p.featured).sort((a, b) => a.featured! - b.featured!);
  const [lead, ...pair] = [...chosen, ...projects.filter((p) => !p.featured)].slice(0, 3);
  const top = new Set([lead, ...pair]);
  const remaining = projects.filter((p) => !top.has(p));
  const more = remaining.filter((p) => groupOf(p) !== EARLIER);
  const earlier = remaining.filter((p) => groupOf(p) === EARLIER);

  return (
    <>
      <Lead p={lead} />
      <Pairs items={pair} />
      {more.length > 0 && (
        <div className="show-rest" data-four={(more.length % 3 !== 0 && more.length % 4 === 0) || undefined}>
          {more.map((p) => (
            <Link key={p.id} to={projectPath(p)}>
              <div className="frame"><ProjectMedia project={p} /></div>
              <h2>{p.title}</h2>
            </Link>
          ))}
        </div>
      )}
      {earlier.length > 0 && (
        <section>
          <h2 className="show-more show-more-list">{EARLIER}</h2>
          <ul className="show-list">
            {earlier.map((p) => (
              <li key={p.id}>
                <Link to={projectPath(p)}>
                  <h3>{p.title}</h3>
                  <span className="blurb">{blurb(p)}</span>
                  <Meta p={p} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Group({ projects }: { projects: Project[] }) {
  // An odd count gets a lead and an even count is all pairs, so no card is left alone in a row.
  const lead = projects.length % 2 === 1 ? projects[0] : null;
  return (
    <>
      {lead && <Lead p={lead} />}
      <Pairs items={lead ? projects.slice(1) : projects} />
    </>
  );
}

// Remembered so that coming back from a project page keeps the filter.
let lastFilter = 'All';

export default function Showcase({ projects }: { projects: Project[] }) {
  const [filter, setFilter] = useState(lastFilter);
  // A filter only appears once it has a project in it.
  const filters = ['All', ...GROUPS.filter((g) => projects.some((p) => groupOf(p) === g))];

  return (
    <>
      <div className="work-filters" role="group" aria-label="Filter projects">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={(e) => {
              lastFilter = f;
              setFilter(f);
              e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' });
            }}
          >
            {f}
          </button>
        ))}
      </div>
      <div className="show" key={filter}>
        {filter === 'All' ? <Everything projects={projects} /> : <Group projects={projects.filter((p) => groupOf(p) === filter)} />}
      </div>
    </>
  );
}
