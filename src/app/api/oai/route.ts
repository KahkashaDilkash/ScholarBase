import { NextResponse } from "next/server";

import { SITE_URL } from "@/constants/seo";
import { escapeXml as escapeXmlText } from "@/lib/html";
import { checkRateLimit, getRequestIpKey } from "@/lib/rate-limit";
import {
  buildOaiHeader,
  buildOaiMetadata,
  oaiEnvelope,
  oaiErrorXml,
  oaiSetSpec,
  parseOaiIdentifier,
  type OaiRecordItem,
} from "@/lib/publishing/oai-pmh";
import {
  getOaiArticleRecord,
  listOaiArticleRecords,
  listOaiSets,
  type VenueType,
} from "@/lib/publishing/public";
import { venueBasePath } from "@/components/publishing/VenueMasthead";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const BASE_URL = `${SITE_URL}/api/oai`;

function xmlResponse(body: string, status = 200) {
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}

function parseOaiDate(raw: string | null): Date | null | "invalid" {
  if (!raw) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00Z` : raw;
  const parsed = new Date(iso);
  return isNaN(parsed.getTime()) ? "invalid" : parsed;
}

function parseSetSpec(raw: string | null): { venueType?: VenueType; venueSlug?: string } | null {
  if (!raw) return {};
  const parts = raw.split(":");
  if (parts.length !== 2) return null;
  const [prefix, slug] = parts;
  if (!slug || (prefix !== "sbj" && prefix !== "sbc")) return null;
  return {
    venueType: prefix === "sbj" ? "JOURNAL" : "CONFERENCE",
    venueSlug: slug,
  };
}

function toRecordItem(entry: {
  venue: OaiRecordItem["venue"];
  article: OaiRecordItem["article"];
  updatedAt: Date;
}): OaiRecordItem {
  const base = venueBasePath(entry.venue.type);
  return {
    venue: entry.venue,
    article: entry.article,
    datestamp: entry.updatedAt,
    articleUrl: `${SITE_URL}${base}/${entry.venue.slug}/article/${entry.article.id}`,
  };
}

function buildToken(offset: number, prefix: string, set?: string, from?: string, until?: string): string {
  return Buffer.from(
    JSON.stringify({ offset, prefix, set: set || "", from: from || "", until: until || "" }),
    "utf8",
  ).toString("base64url");
}

function parseToken(token: string): { offset: number; prefix: string; set: string; from: string; until: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(token, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof parsed.offset !== "number" || !Number.isInteger(parsed.offset) || parsed.offset < 0) {
      return null;
    }
    return {
      offset: parsed.offset,
      prefix: typeof parsed.prefix === "string" ? parsed.prefix : "oai_dc",
      set: typeof parsed.set === "string" ? parsed.set : "",
      from: typeof parsed.from === "string" ? parsed.from : "",
      until: typeof parsed.until === "string" ? parsed.until : "",
    };
  } catch {
    return null;
  }
}

async function handleOai(params: URLSearchParams) {
  const verb = params.get("verb");
  const requestParams: Record<string, string> = {};
  for (const [k, v] of params.entries()) requestParams[k] = v;

  if (!verb) {
    return xmlResponse(oaiErrorXml(BASE_URL, "badVerb", "Missing OAI-PMH verb."), 400);
  }

  if (verb === "Identify") {
    return xmlResponse(
      oaiEnvelope(
        BASE_URL,
        requestParams,
        `<Identify>
    <repositoryName>ScholarBase Academic Publishing</repositoryName>
    <baseURL>${escapeXmlText(BASE_URL)}</baseURL>
    <protocolVersion>2.0</protocolVersion>
    <adminEmail>support@scholarbase.app</adminEmail>
    <earliestDatestamp>2025-01-01T00:00:00Z</earliestDatestamp>
    <deletedRecord>no</deletedRecord>
    <granularity>YYYY-MM-DDThh:mm:ssZ</granularity>
  </Identify>`,
      ),
    );
  }

  if (verb === "ListMetadataFormats") {
    return xmlResponse(
      oaiEnvelope(
        BASE_URL,
        requestParams,
        `<ListMetadataFormats>
    <metadataFormat>
      <metadataPrefix>oai_dc</metadataPrefix>
      <schema>http://www.openarchives.org/OAI/2.0/oai_dc.xsd</schema>
      <metadataNamespace>http://www.openarchives.org/OAI/2.0/oai_dc/</metadataNamespace>
    </metadataFormat>
    <metadataFormat>
      <metadataPrefix>jats</metadataPrefix>
      <schema>https://jats.nlm.nih.gov/publishing/1.4/JATS-journalpublishing1-4.xsd</schema>
      <metadataNamespace>https://jats.nlm.nih.gov/ns/archiving/1.4/</metadataNamespace>
    </metadataFormat>
  </ListMetadataFormats>`,
      ),
    );
  }

  if (verb === "ListSets") {
    const venues = await listOaiSets();
    if (venues.length === 0) {
      return xmlResponse(oaiErrorXml(BASE_URL, "noSetHierarchy", "No published venues available.", requestParams));
    }
    const setsXml = venues
      .map(
        (venue) => `<set>
      <setSpec>${escapeXmlText(oaiSetSpec(venue))}</setSpec>
      <setName>${escapeXmlText(venue.name)}</setName>
    </set>`,
      )
      .join("\n    ");
    return xmlResponse(oaiEnvelope(BASE_URL, requestParams, `<ListSets>${setsXml}</ListSets>`));
  }

  if (verb === "GetRecord") {
    const identifier = params.get("identifier");
    const prefix = params.get("metadataPrefix");
    if (!identifier || !prefix) {
      return xmlResponse(oaiErrorXml(BASE_URL, "badArgument", "identifier and metadataPrefix are required.", requestParams));
    }
    if (prefix !== "oai_dc" && prefix !== "jats") {
      return xmlResponse(oaiErrorXml(BASE_URL, "cannotDisseminateFormat", `Unsupported metadataPrefix: ${prefix}`, requestParams));
    }
    const found = await getOaiArticleRecord(parseOaiIdentifier(identifier));
    if (!found) {
      return xmlResponse(oaiErrorXml(BASE_URL, "idDoesNotExist", "No matching published article found.", requestParams));
    }
    const item = toRecordItem(found);
    return xmlResponse(
      oaiEnvelope(
        BASE_URL,
        requestParams,
        `<GetRecord><record>${buildOaiHeader(item)}${buildOaiMetadata(item, prefix)}</record></GetRecord>`,
      ),
    );
  }

  if (verb === "ListIdentifiers" || verb === "ListRecords") {
    const tokenRaw = params.get("resumptionToken");
    let offset = 0;
    let prefix = params.get("metadataPrefix") ?? "";
    let setRaw = params.get("set");
    let fromRaw = params.get("from");
    let untilRaw = params.get("until");

    if (tokenRaw) {
      const parsedToken = parseToken(tokenRaw);
      if (!parsedToken) {
        return xmlResponse(oaiErrorXml(BASE_URL, "badResumptionToken", "Invalid resumptionToken.", requestParams));
      }
      offset = parsedToken.offset;
      prefix = parsedToken.prefix;
      setRaw = parsedToken.set || null;
      fromRaw = parsedToken.from || null;
      untilRaw = parsedToken.until || null;
    }

    if (!prefix) {
      return xmlResponse(oaiErrorXml(BASE_URL, "badArgument", "metadataPrefix is required.", requestParams));
    }
    if (prefix !== "oai_dc" && prefix !== "jats") {
      return xmlResponse(oaiErrorXml(BASE_URL, "cannotDisseminateFormat", `Unsupported metadataPrefix: ${prefix}`, requestParams));
    }

    const from = parseOaiDate(fromRaw);
    const until = parseOaiDate(untilRaw);
    if (from === "invalid" || until === "invalid") {
      return xmlResponse(oaiErrorXml(BASE_URL, "badArgument", "Invalid from/until datestamp.", requestParams));
    }
    const setFilter = parseSetSpec(setRaw);
    if (!setFilter) {
      return xmlResponse(oaiErrorXml(BASE_URL, "badArgument", "Invalid set specification.", requestParams));
    }

    const { total, items } = await listOaiArticleRecords({
      venueType: setFilter.venueType,
      venueSlug: setFilter.venueSlug,
      from: from ?? undefined,
      until: until ?? undefined,
      offset,
      limit: PAGE_SIZE,
    });

    if (items.length === 0) {
      return xmlResponse(oaiErrorXml(BASE_URL, "noRecordsMatch", "No published articles match the query.", requestParams));
    }

    const nextOffset = offset + items.length;
    const resumption =
      nextOffset < total
        ? `<resumptionToken completeListSize="${total}" cursor="${offset}">${buildToken(
            nextOffset,
            prefix,
            setRaw ?? undefined,
            fromRaw ?? undefined,
            untilRaw ?? undefined,
          )}</resumptionToken>`
        : offset > 0
          ? `<resumptionToken completeListSize="${total}" cursor="${offset}"/>`
          : "";

    if (verb === "ListIdentifiers") {
      const headers = items.map((entry) => buildOaiHeader(toRecordItem(entry))).join("\n    ");
      return xmlResponse(
        oaiEnvelope(BASE_URL, requestParams, `<ListIdentifiers>${headers}${resumption}</ListIdentifiers>`),
      );
    }

    const records = items
      .map((entry) => {
        const recordItem = toRecordItem(entry);
        return `<record>${buildOaiHeader(recordItem)}${buildOaiMetadata(recordItem, prefix as "oai_dc" | "jats")}</record>`;
      })
      .join("\n    ");
    return xmlResponse(
      oaiEnvelope(BASE_URL, requestParams, `<ListRecords>${records}${resumption}</ListRecords>`),
    );
  }

  return xmlResponse(oaiErrorXml(BASE_URL, "badVerb", `Illegal OAI-PMH verb: ${verb}`, requestParams));
}

export async function GET(request: Request) {
  const rateLimit = await checkRateLimit({
    namespace: "oai:pmh",
    key: getRequestIpKey(request.headers),
    limit: 60,
    window: "1 m",
    onDegraded: "open",
  });
  if (!rateLimit.allowed) {
    return xmlResponse(
      oaiErrorXml(BASE_URL, "badArgument", "Too many requests. Please slow down.", {}),
      429,
    );
  }
  const url = new URL(request.url);
  return handleOai(url.searchParams);
}

export async function POST(request: Request) {
  const rateLimit = await checkRateLimit({
    namespace: "oai:pmh",
    key: getRequestIpKey(request.headers),
    limit: 60,
    window: "1 m",
    onDegraded: "open",
  });
  if (!rateLimit.allowed) {
    return xmlResponse(
      oaiErrorXml(BASE_URL, "badArgument", "Too many requests. Please slow down.", {}),
      429,
    );
  }
  const form = await request.formData().catch(() => null);
  const params = new URLSearchParams();
  if (form) {
    for (const [k, v] of form.entries()) {
      if (typeof v === "string") params.set(k, v);
    }
  }
  return handleOai(params);
}
