/**
 * The command that builds the GitHub Pages site: it takes no option,
 * and says in its help what it builds and where.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and parse several argument lists. `index.ts` runs
 * it.
 *
 * @module
 */
import { Command } from "commander";

/** Text shown after the generated help. */
const HELP_AFTER = `
Run it through npm:
  npm run build:pages

The site is the User Manual and the Disclosure, as the app serves them,
with their stylesheet and their icon, and the Gallery, a page of
screenshots that the site alone has. The manual is also the site's first
page, index.html. Every file is copied unchanged into _site/, at the top
of the project: the Gallery's page from scripts/build-pages-site/, its
screenshots from assets/images/gallery/, and the rest from
app/staking/ui/. Git ignores _site/.

Before anything is written, each page's links are checked: a link to a
file the site does not hold stops the build and names the file.

The folder is made when it is missing. A file already in it under one of
the site's names is replaced; nothing else in it is touched.
.github/workflows/pages.yml runs this command and publishes the folder.

Exit codes: 0 built, 1 bad arguments, a missing file or a broken link.`;

/**
 * Declares the command.
 *
 * @param build - Builds the site.
 * @returns A fresh command.
 */
export function buildCommand(build: () => Promise<void>): Command {
  return new Command("build-pages-site")
    .description(
      "Assemble the site GitHub Pages serves: the User Manual, the " +
        "Disclosure and the Gallery.",
    )
    .addHelpText("after", HELP_AFTER)
    .action(() => build());
}
