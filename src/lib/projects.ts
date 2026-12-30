import content from '../content.json';

export type Caption = { title: string; text: string };

export type Project = {
  id: string;
  title: string;
  company: string;
  year: string;
  role: string;
  category?: string;
  description: string; // Summary at the top of the project page
  cardDescription?: string; // Shorter text for the card (falls back to description)
  /** 1 = large lead card, 2 and 3 = medium. Leave out for everything else. */
  featured?: 1 | 2 | 3;
  hidden?: boolean; // Not listed, but still reachable by its link
  disabled?: boolean; // Placeholder with no page

  image: string; // Card image
  cloudflareImageId?: string; // Hosted copy of the card image
  cloudflareR2Url?: string; // Hosted card video
  modalImage?: string; // Main image on the project page, when there is no gallery
  cloudflareModalR2Url?: string; // Hosted video for the project page, when there is no gallery
  galleryImages?: string[]; // The first is the page's main image, the rest go in the walkthrough
  captions?: Caption[]; // One per page image, in the same order
  imageRatio?: number; // Width / height of the walkthrough images
  galleryFooter?: string;
  externalUrl?: string;

  overview?: string;
  challenges?: string[];
  solutions?: string[];
  features?: string[]; // Shown as "Key features"
  process?: string; // Shown as "How I built it"
  growthAndEvolution?: string;
  highlights?: string[];
  outcomes?: string[];
  toolsUsed?: string[];
};

const all = (content.projects as unknown as Project[]).filter((p) => !p.disabled);

// Featured projects come first, by number. Then PayPal, Shopify, Personal and earlier work, each in content.json order.
const ORDER = ['PayPal', 'Shopify', 'Personal'];
const rank = (p: Project) => {
  const i = ORDER.indexOf(p.category ?? '');
  return i < 0 ? ORDER.length : i;
};

/** Projects shown on the site, in display order. */
export const projects = all.filter((p) => !p.hidden).sort((a, b) => (a.featured ?? 9) - (b.featured ?? 9) || rank(a) - rank(b));

export const blurb = (p: Project) => p.cardDescription || p.description;
export const slugOf = (p: Project) => p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const projectPath = (p: Project) => `/work/${slugOf(p)}`;
export const findProject = (slug: string) => all.find((p) => slugOf(p) === slug);
/** Finds the project for a link from when projects opened in a modal, such as /work#3. */
export const findByOldHash = (hash: string) =>
  all.find((p) => p.id === hash || p.title.toLowerCase().replace(/\s+/g, '-') === hash);

export const isVideo = (url?: string) => !!url && /\.(mp4|webm|ogg|mov)$/i.test(url);
