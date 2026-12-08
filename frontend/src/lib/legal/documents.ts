import { readFile } from "node:fs/promises";
import path from "node:path";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";

/**
 * The legal documents live as markdown in the repository, not as JSX.
 *
 * A registered address, a Grievance Officer's name or a clause a lawyer marked
 * up has to be changeable by somebody who does not write React. Markdown plus a
 * redeploy is a text edit; the same content in JSX is a code change with a code
 * review attached, and in practice that means it does not get done.
 *
 * Rendered at BUILD TIME into static HTML. These are the most-visited public
 * pages on the site - Google's OAuth reviewer reads them - and neither should
 * depend on the API being up.
 */

/**
 * THE VERSION IN FORCE. One place, and this is it.
 *
 * Raising either number re-asks every salon to accept, so it is a deliberate
 * act, not a side effect of editing a typo. `assertVersionsMatch` below fails
 * the build if a document's own printed version line disagrees with what is
 * declared here - the two drifting apart would mean recording an acceptance of
 * a version nobody was ever shown.
 */
export const LEGAL_VERSIONS = {
  privacy: "2",
  terms: "2",
} as const;

export type LegalSlug = keyof typeof LEGAL_VERSIONS;

const TITLES: Record<LegalSlug, string> = {
  privacy: "Privacy Policy",
  terms: "Terms of Service",
};

export type LegalDocument = {
  slug: LegalSlug;
  title: string;
  version: string;
  html: string;
};

/**
 * Markdown to HTML, with GitHub-flavoured tables.
 *
 * Both documents are largely tables - what data is held, how long, on what
 * basis - and CommonMark alone has no table syntax at all, so without
 * remark-gfm they render as runs of pipe characters.
 *
 * `allowDangerousHtml` is deliberately NOT set, so raw HTML embedded in the
 * markdown is dropped rather than executed. The content is trusted today, but
 * these files exist precisely so that non-developers can edit them, and a
 * pipeline that executes whatever is pasted into it is a bad thing to hand
 * somebody along with an invitation to paste.
 */
const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeStringify);

/**
 * The document must print the same version it is declared to be.
 *
 * Checked against the rendered text rather than the raw markdown so that a
 * version buried in a comment cannot satisfy it - it has to be visible to the
 * person accepting.
 */
function assertVersionMatches(slug: LegalSlug, html: string): string {
  const expected = LEGAL_VERSIONS[slug];
  if (!html.includes(`Version ${expected}`)) {
    throw new Error(
      `Legal document "${slug}" does not print "Version ${expected}". ` +
        `LEGAL_VERSIONS says ${expected}; update src/content/legal/${slug}.md ` +
        `to match, or change LEGAL_VERSIONS if the version really did change. ` +
        `They must agree: an acceptance record naming a version the reader was ` +
        `never shown is worth nothing.`,
    );
  }
  return expected;
}

export async function loadLegalDocument(
  slug: LegalSlug,
): Promise<LegalDocument> {
  const file = path.join(process.cwd(), "src", "content", "legal", `${slug}.md`);
  const markdown = await readFile(file, "utf8");
  const html = String(await processor.process(markdown));

  return {
    slug,
    title: TITLES[slug],
    version: assertVersionMatches(slug, html),
    html,
  };
}
