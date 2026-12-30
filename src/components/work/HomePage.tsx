import { Navigate, useLocation } from 'react-router-dom';
import content from '../../content.json';
import { findByOldHash, projectPath, projects } from '../../lib/projects';
import Showcase from './Showcase';
import { TypingFooter } from './TypingFooter';
import './work.css';

const hero = content.hero as { title: string; subtitle?: string };

export default function HomePage() {
  const { hash } = useLocation();
  const linked = hash && findByOldHash(decodeURIComponent(hash.slice(1)));
  if (linked) return <Navigate to={projectPath(linked)} replace />;

  return (
    <div className="work max-w-7xl mx-auto px-4 sm:px-6 md:px-8 lg:px-12 pt-12 pb-40">
      <header className="mb-12">
        <h1 className="type-display mb-4">
          {hero.title}
        </h1>
        {hero.subtitle && (
          <p className="type-intro max-w-3xl">
            {hero.subtitle}
          </p>
        )}
      </header>
      <TypingFooter />
      <Showcase projects={projects} />
    </div>
  );
}
