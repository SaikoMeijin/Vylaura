import { loadLegalDocument, type LegalSlug } from "@/lib/legal/documents";

/**
 * Renders one legal document as static HTML.
 *
 * A Server Component with no "use client": the markdown is read and converted
 * at build time, so the browser receives finished HTML and no markdown parser.
 *
 * `dangerouslySetInnerHTML` is safe here specifically because the pipeline in
 * lib/legal/documents.ts drops raw HTML rather than passing it through - the
 * only markup reaching this point is what remark itself generated from
 * markdown.
 */
export async function LegalDocument({ slug }: { slug: LegalSlug }) {
  const doc = await loadLegalDocument(slug);

  return (
    <article className="legal-prose">
      <div dangerouslySetInnerHTML={{ __html: doc.html }} />
    </article>
  );
}

export async function legalMetadata(slug: LegalSlug) {
  const doc = await loadLegalDocument(slug);
  return {
    title: `${doc.title} · Vylaura`,
    description: `Vylaura ${doc.title}, version ${doc.version}.`,
  };
}
