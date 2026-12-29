import { useState } from 'react';
import { generateCloudflareImageUrl } from '../../lib/cloudflare';
import { isVideo, Project } from '../../lib/projects';

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A project's card image or video. The title is always beside it, so the image itself is decorative. */
export function ProjectMedia({ project, eager }: { project: Project; eager?: boolean }) {
  const hosted = project.cloudflareImageId && generateCloudflareImageUrl(project.cloudflareImageId);
  const [failed, setFailed] = useState(false);

  if (isVideo(project.cloudflareR2Url)) {
    return <video className="media" src={project.cloudflareR2Url} autoPlay={!reducedMotion()} loop muted playsInline preload="metadata" aria-hidden="true" />;
  }
  return (
    <img
      className="media"
      src={hosted && !failed ? hosted : encodeURI(project.image)}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      onError={() => setFailed(true)}
    />
  );
}
