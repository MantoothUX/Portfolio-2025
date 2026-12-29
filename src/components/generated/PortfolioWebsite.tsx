import { Mail, Linkedin, Github } from 'lucide-react';
import { motion, MotionConfig } from 'framer-motion';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { cn } from '../../lib/utils';
import contentData from '../../content.json';
import { useScrollMemory } from '../../hooks/use-scroll-memory';
import { findProject } from '../../lib/projects';
import OptimizedImage from '../OptimizedImage';
import { ProcessCards } from '../ProcessCards';
import HomePage from '../work/HomePage';
import ProjectPage from '../work/ProjectPage';

type PortfolioWebsiteProps = {
  className?: string;
};

const AboutPage = () => {
  const aboutContent = contentData?.about || {
    headline: "About Me",
    photo: "",
    bio: [
      "Hi! I'm a UX designer passionate about creating intuitive, delightful experiences that solve real user problems. With over 8 years of experience in the industry, I've had the privilege of working with leading companies to transform complex challenges into elegant solutions.",
      "My approach combines deep user research, rapid prototyping, and close collaboration with engineering teams to deliver products that users love. I believe the best design is invisible—it just works.",
      "When I'm not pushing pixels, you can find me mentoring junior designers, speaking at design conferences, or exploring new cities for creative inspiration."
    ],
    resume: "",
    skills: {
      "User Research": ["Usability Testing", "User Interviews", "A/B Testing"],
      "UI Design": ["Design Systems", "Prototyping", "Interaction Design"],
      "Tools": ["Figma", "Adobe XD", "Principle", "Framer"],
      "Other": ["HTML/CSS", "Design Thinking", "Agile/Scrum"]
    }
  };

  const contactInfo = contentData?.contact || {
    email: "hello@example.com",
    linkedin: "https://linkedin.com",
    github: "https://github.com"
  };

  return <motion.div exit={{
    opacity: 0
  }} className="min-h-screen pb-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-8 lg:px-12 py-12">
        <motion.div initial={{
        y: 20,
        opacity: 0
      }} animate={{
        y: 0,
        opacity: 1
      }} transition={{
        delay: 0.1
      }}>
          <div>
            {aboutContent.headline && (
              <h1 className="type-display mb-6">{aboutContent.headline}</h1>
            )}
            <div className="grid gap-8 md:gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-start">
              {aboutContent.photo && (
                <div>
                  <OptimizedImage
                    src={aboutContent.photo}
                    alt="Josh Mantooth"
                    cloudflareImageId={(contentData?.about as any)?.cloudflareImageId}
                    cloudflareR2Url={(contentData?.about as any)?.cloudflareR2Url}
                    className="w-full h-full object-cover"
                    containerClassName="w-80 max-w-full aspect-square"
                    style={{ borderRadius: '16px' }}
                  />
                </div>
              )}
              <div className="max-w-lg space-y-4 type-body text-(--soft)">
                {aboutContent.bio.map((paragraph, index) => {
                  // Check if paragraph contains "resume" and we have a resume URL
                  if (paragraph.toLowerCase().includes("resume") && aboutContent.resume) {
                    const parts = paragraph.split(/(resume)/i);
                    return (
                      <p key={index}>
                        {parts[0]}
                        {parts[1] && (
                          <>
                            <a 
                              href={aboutContent.resume} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="text-[#13531C] dark:text-green-400 hover:underline font-semibold"
                              style={{ fontFamily: "'balto', sans-serif", fontWeight: 500 }}
                            >
                              {parts[1]}
                            </a>
                            {parts[2]}
                          </>
                        )}
                      </p>
                    );
                  }
                  return <p key={index}>{paragraph}</p>;
                })}
              </div>
            </div>
          </div>

          <section className="pg-section">
            <h2>Skills & Expertise</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-8">
              {Object.entries(aboutContent.skills).map(([category, skills]) => <div key={category} className="space-y-3">
                  <h3 className="text-(--ink)" style={{ fontFamily: "'balto', sans-serif", fontWeight: 500 }}>{category}</h3>
                  <ul className="space-y-2">
                    {skills.map(skill => <li key={skill} className="type-body text-(--soft) flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-green-500 dark:bg-green-500" />
                        {skill}
                      </li>)}
                  </ul>
                </div>)}
            </div>
          </section>

          <ProcessCards />

          <section className="pg-section">
            <h2>Let's connect</h2>
            <div className="flex flex-wrap gap-4">
              <a href={`mailto:${contactInfo.email}`} className="flex items-center gap-2 px-6 py-3 bg-[#13531C] dark:bg-green-700 text-white dark:text-green-50 rounded-full hover:bg-green-800 dark:hover:bg-green-600 transition-colors font-semibold" style={{ fontFamily: "'balto', sans-serif", fontWeight: 500 }}>
                <Mail className="w-5 h-5" />
                Email
              </a>
              <a href={contactInfo.linkedin} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 px-6 py-3 border border-(--edge) bg-(--raised) text-(--ink) rounded-full hover:bg-(--plate) transition-colors" style={{ fontFamily: "'balto', sans-serif" }}>
                <Linkedin className="w-5 h-5" />
                LinkedIn
              </a>
              <a href={contactInfo.github} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 px-6 py-3 border border-(--edge) bg-(--raised) text-(--ink) rounded-full hover:bg-(--plate) transition-colors" style={{ fontFamily: "'balto', sans-serif" }}>
                <Github className="w-5 h-5" />
                GitHub
              </a>
            </div>
          </section>
        </motion.div>
      </div>
    </motion.div>;
};

// @component: PortfolioWebsite
export const PortfolioWebsite = (props: PortfolioWebsiteProps) => {
  const { pathname } = useLocation();
  const { slug } = useParams();
  useScrollMemory();

  const project = slug ? findProject(slug) : undefined;
  if (slug && !project) return <Navigate to="/work" replace />;

  return (
    <MotionConfig reducedMotion="user">
      <div className={cn('min-h-screen relative', props.className)} style={{ background: 'var(--paper)' }}>
        {/* Paper grain behind everything */}
        <div className="fixed inset-0 z-0 pointer-events-none" style={{ backgroundImage: 'var(--grain)' }} />
        <motion.div
          className="relative z-10"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.25, 0.1, 0.25, 1] }}
        >
          {pathname === '/about' ? <AboutPage /> : project ? <ProjectPage project={project} /> : <HomePage />}
        </motion.div>
      </div>
    </MotionConfig>
  );
};
