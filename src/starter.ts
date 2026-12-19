// `samebook starter`: ready-made chapters, so a new book is useful from day one.
// The "about" lines matter: their words decide which tasks open each chapter.
import type { Store } from './store.ts';
import type { NewPage, Page } from './types.ts';

export const STARTER_PAGES: NewPage[] = [
  {
    name: 'design',
    title: 'Design',
    about: 'Look and feel: colors, layout, spacing, typography, fonts, buttons, icons, UI, UX, styling, animation, branding, mockups',
  },
  {
    name: 'coding',
    title: 'Coding',
    about: 'How code is written: code, programming, functions, bugs, errors, crashes, debugging, fixes, refactoring, tests, types, TypeScript, JavaScript, Python, performance, reviews, commits',
  },
  {
    name: 'frontend',
    title: 'Coding + Design',
    about: 'Building what people see: components, screens, forms, React, Next.js, Tailwind, CSS, HTML, frontend, responsive, accessibility',
    includes: ['design', 'coding'],
  },
  {
    name: 'backend',
    title: 'Backend',
    about: 'Servers and data: API, server, database, SQL, Postgres, auth, login, queues, jobs, caching, deployment, infrastructure',
    includes: ['coding'],
  },
  {
    name: 'writing',
    title: 'Writing',
    about: 'Words: emails, docs, README, copy, messages, blog posts, announcements, tone, grammar',
  },
];

/** Add any starter chapters the book doesn't have yet. Returns the ones added. */
export function addStarterPages(store: Store): Page[] {
  const added: Page[] = [];
  for (const p of STARTER_PAGES) {
    if (store.page(p.name)) continue;
    added.push(store.addPage(p));
  }
  // A chapter made earlier as a plain page (e.g. "design" made by a note) keeps its notes;
  // only give it a description if it has none yet.
  for (const p of STARTER_PAGES) {
    const existing = store.page(p.name);
    if (existing && !existing.about && p.about) store.updatePage(p.name, { about: p.about });
  }
  return added;
}
