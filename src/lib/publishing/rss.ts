import { SITE_URL } from "@/constants/seo";
import { venueBasePath } from "@/components/publishing/VenueMasthead";
import { escapeXml as xml } from "@/lib/html";
import type { ArticleSummary, PublicVenue } from "@/lib/publishing/public";

/** Builds an RSS 2.0 XML feed for one published journal or conference. */
export function buildVenueRssXml(
  venue: PublicVenue,
  articles: readonly ArticleSummary[],
): string {
  const base = `${SITE_URL}${venueBasePath(venue.type)}/${venue.slug}`;
  const feedUrl = `${base}/feed.xml`;

  const items = articles
    .slice(0, 50)
    .map((article) => {
      const link = `${base}/article/${article.id}`;
      const pubDate = (article.publishedAt ?? article.submittedAt).toUTCString();
      const authors = article.authors.map((author) => author.name).join(", ");
      const summary = [
        authors ? `Authors: ${authors}.` : "",
        article.abstract?.trim() ?? "",
      ]
        .filter(Boolean)
        .join(" ");

      return `    <item>
      <title>${xml(article.title)}</title>
      <link>${xml(link)}</link>
      <guid isPermaLink="true">${xml(link)}</guid>
      <pubDate>${xml(pubDate)}</pubDate>
      ${authors ? `<dc:creator>${xml(authors)}</dc:creator>` : ""}
      ${summary ? `<description>${xml(summary)}</description>` : ""}
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xml(venue.name)}</title>
    <link>${xml(base)}</link>
    <description>${xml(`${venue.name} — published by ${venue.publisherName}`)}</description>
    <language>${xml((venue.language || "en").slice(0, 12))}</language>
    <atom:link href="${xml(feedUrl)}" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>
`;
}
