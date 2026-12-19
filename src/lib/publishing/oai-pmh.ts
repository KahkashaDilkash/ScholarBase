import { escapeXml as xml } from "@/lib/html";
import { buildJatsXml } from "@/lib/publishing/jats";
import type { ArticleSummary, PublicVenue } from "@/lib/publishing/public";

export type OaiVerb =
  | "Identify"
  | "ListMetadataFormats"
  | "ListSets"
  | "ListIdentifiers"
  | "ListRecords"
  | "GetRecord";

export type OaiRecordItem = {
  article: ArticleSummary;
  venue: PublicVenue;
  articleUrl: string;
  datestamp: Date;
};

function isoSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function oaiSetSpec(venue: Pick<PublicVenue, "type" | "slug">): string {
  return `${venue.type === "JOURNAL" ? "sbj" : "sbc"}:${venue.slug}`;
}

export function oaiIdentifier(articleId: string): string {
  return `oai:scholarbase.app:${articleId}`;
}

export function parseOaiIdentifier(identifier: string): string {
  return identifier.startsWith("oai:scholarbase.app:")
    ? identifier.slice("oai:scholarbase.app:".length)
    : identifier;
}

export function oaiEnvelope(
  baseUrl: string,
  params: Record<string, string>,
  body: string,
  now = new Date(),
): string {
  const attrs = Object.entries(params)
    .filter(([, value]) => Boolean(value))
    .map(([key, value]) => `${xml(key)}="${xml(value)}"`)
    .join(" ");

  return `<?xml version="1.0" encoding="UTF-8"?>
<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.openarchives.org/OAI/2.0/ http://www.openarchives.org/OAI/2.0/OAI-PMH.xsd">
  <responseDate>${isoSeconds(now)}</responseDate>
  <request${attrs ? ` ${attrs}` : ""}>${xml(baseUrl)}</request>
  ${body}
</OAI-PMH>
`;
}

export function oaiErrorXml(
  baseUrl: string,
  code: string,
  message: string,
  params: Record<string, string> = {},
): string {
  return oaiEnvelope(
    baseUrl,
    params,
    `<error code="${xml(code)}">${xml(message)}</error>`,
  );
}

export function buildOaiHeader(item: OaiRecordItem): string {
  return `<header>
      <identifier>${xml(oaiIdentifier(item.article.id))}</identifier>
      <datestamp>${isoSeconds(item.datestamp)}</datestamp>
      <setSpec>${xml(oaiSetSpec(item.venue))}</setSpec>
    </header>`;
}

export function buildDublinCoreMetadata(item: OaiRecordItem): string {
  const { article, venue, articleUrl } = item;
  const issn = venue.eissn ?? venue.issn;
  const creators = article.authors
    .map((author) => `<dc:creator>${xml(author.name)}</dc:creator>`)
    .join("");
  const subjects = (article.keywords ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((subject) => `<dc:subject>${xml(subject)}</dc:subject>`)
    .join("");
  const identifiers = [
    `<dc:identifier>${xml(articleUrl)}</dc:identifier>`,
    article.doi ? `<dc:identifier>https://doi.org/${xml(article.doi)}</dc:identifier>` : "",
    issn ? `<dc:identifier>ISSN ${xml(issn)}</dc:identifier>` : "",
    article.isbn ? `<dc:identifier>ISBN ${xml(article.isbn)}</dc:identifier>` : "",
  ]
    .filter(Boolean)
    .join("");

  return `<metadata>
      <oai_dc:dc xmlns:oai_dc="http://www.openarchives.org/OAI/2.0/oai_dc/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.openarchives.org/OAI/2.0/oai_dc/ http://www.openarchives.org/OAI/2.0/oai_dc/oai_dc.xsd">
        <dc:title>${xml(article.title)}</dc:title>
        ${creators}
        ${subjects}
        ${article.abstract ? `<dc:description>${xml(article.abstract)}</dc:description>` : ""}
        <dc:publisher>${xml(venue.publisherName)}</dc:publisher>
        ${article.publishedAt ? `<dc:date>${article.publishedAt.toISOString().slice(0, 10)}</dc:date>` : ""}
        <dc:type>text</dc:type>
        <dc:format>application/pdf</dc:format>
        ${identifiers}
        <dc:source>${xml(venue.name)}</dc:source>
        ${venue.language ? `<dc:language>${xml(venue.language)}</dc:language>` : ""}
        ${venue.licenseUrl ? `<dc:rights>${xml(venue.licenseUrl)}</dc:rights>` : ""}
      </oai_dc:dc>
    </metadata>`;
}

export function buildOaiMetadata(
  item: OaiRecordItem,
  metadataPrefix: "oai_dc" | "jats",
): string {
  if (metadataPrefix === "oai_dc") {
    return buildDublinCoreMetadata(item);
  }
  const jats = buildJatsXml(item.article, item.venue, item.articleUrl).replace(
    /^<\?xml[^?]*\?>\s*/i,
    "",
  );
  return `<metadata>${jats}</metadata>`;
}
