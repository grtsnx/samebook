// The IMPORT.md that goes next to every backup, so anyone can put the book back without looking it up.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeText } from './files.ts';

const HEADING = '# Bring back your Samebook';

const INSTALL = `## 1. Install Samebook

Skip this if \`samebook\` already works on your computer.

- **Mac or Linux:** open the Terminal, paste this and press Enter:

  \`\`\`bash
  curl -fsSL https://grtsnx.com/samebook | sh
  \`\`\`

- **Windows:** install [Bun](https://bun.sh) first, then run:

  \`\`\`bash
  bun install -g github:grtsnx/samebook
  samebook setup
  \`\`\`
`;

const AFTER = `## 3. Check that it worked

\`\`\`bash
samebook check
\`\`\`

Then restart any AI tool you had open.

## Good to know

- Guides like Taste aren't in the backup. Add them again with \`samebook connect taste\`.
- These files hold your whole book, so keep them private.
`;

const FOLDER_GUIDE = `${HEADING}

This folder holds backups of your Samebook. Each one is a file named after the day it was saved, like \`samebook-2026-12-19.json\`.

${INSTALL}
## 2. Bring your book back

1. Type \`samebook restore\` and a space. Don't press Enter yet.
2. Drag this folder into the Terminal window. That fills in where it is.
3. Press Enter. You get the newest backup.

It looks like this:

\`\`\`bash
samebook restore "/Volumes/MyUSB"
\`\`\`

- **Want an older one?** Drag that file in, instead of the folder.
- **Already have notes on this computer?** Restoring replaces them. It asks first, and keeps a copy. To add the backup to what you have instead, use \`samebook import\` with the file.

${AFTER}`;

const REPO_GUIDE = `${HEADING}

This private repository holds your Samebook, in \`book.json\`. Samebook keeps it up to date.

${INSTALL}
## 2. Bring your book back

Use your own GitHub name and the name of this repository:

\`\`\`bash
samebook backup YOUR-NAME/YOUR-REPOSITORY
\`\`\`

Your notes come back, and from then on this computer stays in step too. If you already have notes here, both sets are kept.

${AFTER}`;

const firstLine = (file: string): string => readFileSync(file, 'utf8').split(/\r?\n/, 1)[0]!;

/** Puts the guide in a backup folder. A file of yours that has the same name is left alone. */
export function addFolderGuide(folder: string): string {
  const usual = join(folder, 'IMPORT.md');
  const file = !existsSync(usual) || firstLine(usual) === HEADING ? usual : join(folder, 'SAMEBOOK-IMPORT.md');
  writeText(file, FOLDER_GUIDE);
  return file;
}

/** Puts the guide in a synced repo, once. Says whether it was added. */
export function addRepoGuide(folder: string): boolean {
  const file = join(folder, 'IMPORT.md');
  if (existsSync(file)) return false;
  writeText(file, REPO_GUIDE);
  return true;
}
