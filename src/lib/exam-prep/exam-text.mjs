/**
 * Normalizes flat "Match List I with List II" text into a two-column Markdown
 * table.
 *
 * The vision extractor is asked to emit match lists as Markdown tables, but
 * LLM output is not guaranteed. When it emits one item per line the reader
 * (RichContent with `preserveLineBreaks`) faithfully renders a long stack of
 * lines instead of two columns. This module is the single normalizer used by
 * both the importer and the existing-row backfill.
 *
 * It is deliberately conservative: it returns the input unchanged unless it
 * can see both list headers and at least two items per list.
 */

const HEADER_I =
  /^\s*(?:[*_>]\s*)*\**\s*list\s*[-–—:]?\s*(?:i|1)(?![ivx0-9])/i;
const HEADER_II =
  /^\s*(?:[*_>]\s*)*\**\s*list\s*[-–—:]?\s*(?:ii|2)(?![ivx0-9])/i;

const ITEM =
  /^\s*(?:[*•\-]\s+)?(?:\*\*)?(?:\(([A-Za-z]{1,4}|[0-9]{1,2})\)|([A-Za-z]{1,4}|[0-9]{1,2})([.)]))\s*(?:\*\*)?\s*(.*)$/;

const TERMINATOR =
  /^\s*(?:[*_>]\s*)*\**\s*(?:choose|select|which|find|identify|match|answer|codes?|options?|directions?|note|hint|solution|explanation)\b/i;

const HTML_TAG = /<[a-z][^>]*>/i;
const TABLE_DIVIDER = /\|\s*:?-{3,}/;

/**
 * True when the text already contains a Markdown pipe table.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function hasMarkdownTable(text) {
  return typeof text === "string" && TABLE_DIVIDER.test(text);
}

/**
 * @param {string} line
 * @returns {boolean}
 */
function isListIHeader(line) {
  return HEADER_I.test(line);
}

/**
 * @param {string} line
 * @returns {boolean}
 */
function isListIIHeader(line) {
  return HEADER_II.test(line);
}

/**
 * @param {string} line
 * @returns {string}
 */
function cleanHeader(line) {
  return line
    .trim()
    .replace(/^[*_>\s]+/, "")
    .replace(/[*_\s]+$/, "")
    .trim();
}

/**
 * @param {string} line
 * @returns {{ token: string, marker: string, text: string, raw: string } | null}
 */
function parseItem(line) {
  const match = ITEM.exec(line);
  if (!match) return null;
  const parenToken = match[1];
  const plainToken = match[2];
  const token = parenToken ?? plainToken ?? "";
  const marker = parenToken ? `(${parenToken})` : `${plainToken}${match[3] ?? "."}`;
  const text = (match[4] ?? "").trim();
  if (!token) return null;
  // "Name)" at the end of a wrapped header is not an item: an unparenthesized
  // marker with no text is far more likely a header continuation.
  if (!text && !parenToken) return null;
  const raw = line
    .trim()
    .replace(/^[*•\-]\s+/, "")
    .replace(/\s+/g, " ");
  return { token, marker, text, raw };
}

/**
 * @param {string} token
 * @returns {"roman" | "alpha" | "numeric" | "other"}
 */
function tokenType(token) {
  if (/^\d{1,2}$/.test(token)) return "numeric";
  if (/^[IVX]+$/.test(token) || /^[ivx]+$/.test(token)) return "roman";
  if (/^[A-Za-z]$/.test(token)) return "alpha";
  return "other";
}

/**
 * @param {Array<{ token: string, raw: string }>} left
 * @param {Array<{ token: string, raw: string }>} right
 * @returns {Array<[string, string]> | null}
 */
function zipRows(left, right) {
  if (left.length < 2 || right.length < 2) return null;
  const rows = [];
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    rows.push([left[i]?.raw ?? "", right[i]?.raw ?? ""]);
  }
  return rows;
}

/**
 * Pair items in reading order for interleaved layouts.
 *
 * @param {Array<{ token: string, raw: string }>} items
 * @returns {Array<[string, string]>}
 */
function pairSequential(items) {
  const rows = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push([items[i]?.raw ?? "", items[i + 1]?.raw ?? ""]);
  }
  return rows;
}

/**
 * @param {Array<{ token: string, raw: string }>} items
 * @returns {Array<[string, string]> | null}
 */
function rowsFromItems(items) {
  if (items.length < 4) return null;
  const types = items.map((item) => tokenType(item.token));
  if (types.some((type) => type === "other")) return null;

  const first = types[0];
  const firstChange = types.findIndex((type) => type !== first);
  if (firstChange < 0) return null;
  const second = types[firstChange];

  // A return to the first marker family means the two lists alternate.
  if (types.slice(firstChange).some((type) => type === first)) {
    const alternates = types.every((type, index) =>
      index % 2 === 0 ? type === first : type === second,
    );
    return alternates ? pairSequential(items) : null;
  }

  const left = items.slice(0, firstChange);
  const right = items.slice(firstChange);
  if (right.some((item) => tokenType(item.token) === first)) return null;
  return zipRows(left, right);
}

/**
 * @param {string} line
 * @returns {boolean}
 */
function isBoldOnly(line) {
  return /^\s*\*\*[^*]+\*\*\s*$/.test(line) || /^\s*__[^_]+__\s*$/.test(line);
}

/**
 * Join a wrapped line without inventing a space after a hyphenated word.
 *
 * @param {string} previous
 * @param {string} next
 * @returns {string}
 */
function smartJoin(previous, next) {
  if (!previous) return next;
  if (!next) return previous;
  return /[-–—/]$/.test(previous) ? `${previous}${next}` : `${previous} ${next}`;
}

/**
 * @param {string} line
 * @returns {boolean}
 */
function isCodesTrailer(line) {
  return /^\s*[A-Za-z().,;:&\s-]*\bcodes?\b\s*[.:]?\s*$/i.test(line);
}

/**
 * @param {string} line
 * @param {boolean} [allowInitial]
 * @returns {{ before: string, marker: string, token: string, rest: string } | null}
 */
function findEmbeddedItem(line, allowInitial = false) {
  const pattern =
    /(?:^|\s)((?:\([A-Za-z0-9]{1,4}\)|[A-Z][.)]|[IVX]{1,4}[.)]|[0-9]{1,2}[.)]))\s+(\S.*)$/g;
  let match;
  while ((match = pattern.exec(line))) {
    const before = line.slice(0, match.index).trim();
    // "Frank W. Young" is a name, not a new item. A single-letter marker is
    // only treated as an item when the word before it is not a name.
    if (!allowInitial && /^[A-Z][.)]$/.test(match[1])) {
      const previousWord = before.split(/\s+/).pop() ?? "";
      const looksLikeName =
        !before ||
        /^[A-Z][a-z]/.test(previousWord) ||
        /^[A-Z]\.?$/.test(previousWord) ||
        /^[A-Z](\.[A-Z])+\.?$/.test(previousWord);
      if (looksLikeName) {
        pattern.lastIndex = match.index + 1;
        continue;
      }
    }
    return {
      before,
      marker: match[1],
      token: match[1].replace(/[().]/g, ""),
      rest: match[2],
    };
  }
  return null;
}

/**
 * Split a line that concatenated several items without newlines
 * ("I. NAD II. SWAYAM III. NDL") into individual items.
 *
 * @param {{ marker: string, text: string }} item
 * @returns {Array<{ token: string, raw: string }>}
 */
function expandItem(item) {
  const out = [];
  let marker = item.marker;
  let rest = item.text;
  for (;;) {
    const embedded = findEmbeddedItem(rest);
    if (!embedded) {
      out.push({
        token: marker.replace(/[().]/g, ""),
        raw: `${marker} ${rest}`.trim(),
      });
      break;
    }
    out.push({
      token: marker.replace(/[().]/g, ""),
      raw: `${marker} ${embedded.before}`.trim(),
    });
    marker = embedded.marker;
    rest = embedded.rest;
  }
  return out;
}

/**
 * @param {string} text
 * @returns {string}
 */
export function normalizeMatchListText(text) {
  if (typeof text !== "string" || text.trim().length === 0) return text;
  // Hand-authored rich HTML owns its own layout.
  if (HTML_TAG.test(text)) return text;
  // Already structured (or contains an unrelated table): never rewrite.
  if (TABLE_DIVIDER.test(text)) return text;

  const lines = text.split("\n");
  const hasExplicitHeaders = lines.some(
    (line) => isListIHeader(line) || isListIIHeader(line),
  );

  // Some papers title the columns "Test"/"Situation" instead of List I/II.
  // Only bold-only lines whose next non-blank line is an item qualify.
  const genericHeaderIndexes = [];
  if (!hasExplicitHeaders) {
    for (let index = 0; index < lines.length; index += 1) {
      if (!isBoldOnly(lines[index])) continue;
      let next = index + 1;
      while (next < lines.length && !lines[next].trim()) next += 1;
      if (next < lines.length && parseItem(lines[next])) {
        genericHeaderIndexes.push(index);
      }
    }
  }
  if (!hasExplicitHeaders && genericHeaderIndexes.length < 2) return text;

  const start = hasExplicitHeaders
    ? lines.findIndex((line) => isListIHeader(line) || isListIIHeader(line))
    : genericHeaderIndexes[0];

  /** @type {Array<{ type: "header", kind: "I" | "II", text: string } | { type: "item", token: string, raw: string }>} */
  const entries = [];

  /**
   * @param {number} index
   * @returns {"I" | "II" | null}
   */
  const headerKindAt = (index) => {
    if (isListIIHeader(lines[index])) return "II";
    if (isListIHeader(lines[index])) return "I";
    // "LIST (Commission Chairman)" after an explicit "LIST I" is the second
    // column even though it lost its numeral in extraction.
    if (
      /^\s*(?:[*_>]\s*)*\**\s*list\s*[-–—:]?\s*\(/i.test(lines[index]) &&
      entries.some((entry) => entry.type === "header" && entry.kind === "I")
    ) {
      return "II";
    }
    if (!hasExplicitHeaders) {
      const genericIndex = genericHeaderIndexes.indexOf(index);
      if (genericIndex === 0) return "I";
      if (genericIndex === 1) return "II";
    }
    return null;
  };

  let i = start;
  let stoppedAt = lines.length;
  /** @type {{ type: "header", kind: "I" | "II", text: string } | { type: "item", token: string, raw: string } | null} */
  let open = null;

  const nextNonBlank = (index) => {
    let next = index + 1;
    while (next < lines.length && !lines[next].trim()) next += 1;
    return next;
  };

  const isTerminatorLine = (index) => {
    if (!TERMINATOR.test(lines[index])) return false;
    if (/[?:.]\s*$/.test(lines[index])) return true;
    const next = nextNonBlank(index);
    if (next >= lines.length) return true;
    return !parseItem(lines[next]) && !headerKindAt(next);
  };

  while (i < lines.length) {
    const line = lines[i];
    const kind = headerKindAt(i);
    if (kind) {
      const header = { type: "header", kind, text: cleanHeader(line) };
      entries.push(header);
      open = header;
      i += 1;
      continue;
    }
    const item = parseItem(line);
    if (item) {
      for (const piece of expandItem(item)) {
        const entry = { type: "item", token: piece.token, raw: piece.raw };
        entries.push(entry);
        open = entry;
      }
      i += 1;
      continue;
    }
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (isTerminatorLine(i)) {
      stoppedAt = i;
      break;
    }
    if (!open) return text;
    // A trailing "Codes" caption belongs to the options block, not the item.
    if (
      open.type === "item" &&
      entries.filter((entry) => entry.type === "item").length >= 4 &&
      isCodesTrailer(line)
    ) {
      stoppedAt = i;
      break;
    }
    // "The correct code is:" after the pairs is an options caption too.
    if (
      open.type === "item" &&
      entries.filter((entry) => entry.type === "item").length >= 4 &&
      /:\s*$/.test(line)
    ) {
      stoppedAt = i;
      break;
    }
    // Wrapped item text or a multi-line header title.
    if (open.type === "item") {
      const embedded = findEmbeddedItem(line);
      if (embedded) {
        if (embedded.before) open.raw = smartJoin(open.raw, embedded.before);
        for (const piece of expandItem({
          marker: embedded.marker,
          text: embedded.rest,
        })) {
          const entry = { type: "item", token: piece.token, raw: piece.raw };
          entries.push(entry);
          open = entry;
        }
        i += 1;
        continue;
      }
      open.raw = smartJoin(open.raw, line.trim());
    } else {
      const embedded = findEmbeddedItem(line, true);
      if (embedded) {
        if (embedded.before) open.text = smartJoin(open.text, embedded.before);
        for (const piece of expandItem({
          marker: embedded.marker,
          text: embedded.rest,
        })) {
          const entry = { type: "item", token: piece.token, raw: piece.raw };
          entries.push(entry);
          open = entry;
        }
        i += 1;
        continue;
      }
      open.text = smartJoin(open.text, line.trim());
    }
    i += 1;
  }

  const headerI = entries.find((e) => e.type === "header" && e.kind === "I");
  const headerII = entries.find((e) => e.type === "header" && e.kind === "II");
  if (!headerI || !headerII) return text;

  const iIndex = entries.indexOf(headerI);
  const iiIndex = entries.indexOf(headerII);
  if (iiIndex < iIndex) return text;

  const between = entries
    .slice(iIndex + 1, iiIndex)
    .filter((e) => e.type === "item");
  const after = entries.slice(iiIndex + 1).filter((e) => e.type === "item");

  /** @type {Array<[string, string]> | null} */
  let rows = null;
  if (between.length >= 2) {
    if (after.some((item) => tokenType(item.token) === "alpha")) return text;
    // Bold section titles ("Why option 1 is correct") are only treated as list
    // headers when the two sides actually balance like a match list.
    if (!hasExplicitHeaders) {
      if (between.length !== after.length) return text;
      if (!between.every((item) => tokenType(item.token) === "alpha")) return text;
      const afterTypes = new Set(after.map((item) => tokenType(item.token)));
      if (
        afterTypes.size !== 1 ||
        !["roman", "numeric"].some((type) => afterTypes.has(type))
      ) {
        return text;
      }
    }
    rows = zipRows(between, after);
  } else {
    if (!hasExplicitHeaders) {
      const counts = new Map();
      for (const item of after) {
        const type = tokenType(item.token);
        counts.set(type, (counts.get(type) ?? 0) + 1);
      }
      const [firstCount, secondCount] = [...counts.values()];
      if (counts.size !== 2 || firstCount !== secondCount) return text;
    }
    rows = rowsFromItems(after);
  }
  if (!rows) return text;
  if (
    [headerI.text, headerII.text, ...rows.flat()].some((cell) =>
      cell.includes("|"),
    )
  ) {
    return text;
  }

  const table = [
    `| ${headerI.text} | ${headerII.text} |`,
    "| --- | --- |",
    ...rows.map(([left, right]) => `| ${left} | ${right} |`),
  ];

  const prefix = lines.slice(0, start);
  const suffix = lines.slice(stoppedAt);
  while (prefix.length && !prefix[prefix.length - 1].trim()) prefix.pop();
  while (suffix.length && !suffix[0].trim()) suffix.shift();

  return [
    ...prefix,
    ...(prefix.length ? [""] : []),
    ...table,
    ...(suffix.length ? ["", ...suffix] : []),
  ].join("\n");
}

/**
 * Put Assertion (A) and Reason (R) on their own paragraphs when extraction
 * stored them on one line.
 *
 * Only labelled forms ending in a colon are split, so a sentence such as
 * "Assertion (A) is correct but Reason (R) is not" is left alone.
 *
 * @param {string} text
 * @returns {string}
 */
export function normalizeAssertionReasonText(text) {
  if (typeof text !== "string" || text.trim().length === 0) return text;
  if (HTML_TAG.test(text)) return text;

  // Only split a labelled Assertion (A): … from a labelled Reason (R): … .
  // The intro sentence ("labelled as Assertion (A) and … Reason (R).") has no
  // colon after the labels, so it is left intact.
  return text.replace(
    /(Assertion\s*['"‘’]?\(?A\)?['"‘’]?\s*\**\s*:[^\n]*?)[ \t]+(?=\**\s*Reasons?\s*['"‘’]?\(?R\)?['"‘’]?\s*\**\s*:)/gi,
    "$1\n\n",
  );
}

/**
 * Rejoin lines that the PDF text layer wrapped, and drop the blank line it
 * inserts between every visual line. Structural lines survive: Markdown table
 * rows, headings, and labelled list items (A., (i), 1., bullets) each start a
 * new line; their wrapped continuations are joined back onto them.
 *
 * @param {string} text
 * @returns {string}
 */
export function normalizeWrappedExamLines(text) {
  if (typeof text !== "string" || text.trim().length === 0) return text;
  const isTable = (line) => /^\s*\|/.test(line);
  const isHeading = (line) => /^\s*#{1,6}\s/.test(line);
  const isListItem = (line) =>
    /^\s*(?:\(?[A-Za-z0-9ivxIVX]{1,4}[.)]|[-•*])\s+/.test(line);
  const isListHeader = (line) =>
    /^\s*list\s*[-–—:]?\s*(?:i{1,3}|iv|v|1|2)\b/i.test(line);
  const isStructural = (line) =>
    isTable(line) || isHeading(line) || isListItem(line) || isListHeader(line);
  const isCaption = (line) =>
    /^\s*(?:choose|select|which|find|identify|match|answer|codes?|options?|directions?|note)\b/i.test(
      line,
    );

  const out = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (out.length === 0) {
      out.push(line);
      continue;
    }
    const previous = out[out.length - 1];
    if (
      isTable(line) ||
      isTable(previous) ||
      isHeading(line) ||
      isStructural(line) ||
      isCaption(line)
    ) {
      out.push(line);
    } else {
      out[out.length - 1] = `${previous} ${line}`;
    }
  }
  return out.join("\n");
}

/**
 * Drop Hindi (Devanagari) text so the question bank stays English-only.
 *
 * A bilingual line usually prints English first and Hindi after a slash, so
 * the English prefix is kept when it has real words. Lines that are Hindi-only
 * (or just a list label before Hindi) are dropped entirely.
 *
 * @param {string} text
 * @returns {string}
 */
export function stripHindiText(text) {
  if (typeof text !== "string" || text.length === 0) return text;
  const devanagari = /[\u0900-\u097F]/;
  if (!devanagari.test(text)) return text;
  const kept = [];
  for (const line of text.split(/\r?\n/)) {
    const match = devanagari.exec(line);
    if (!match) {
      kept.push(line);
      continue;
    }
    const prefix = line
      .slice(0, match.index)
      .replace(/[\s/|\-–—:;,().]+$/, "")
      .trim();
    if ((prefix.match(/[A-Za-z]/g) ?? []).length >= 2) kept.push(prefix);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * All display normalizations for exam content.
 *
 * @param {string} text
 * @returns {string}
 */
const BOILERPLATE_LINE =
  /^\s*(?:Topic\s*[:\-–‐]\s*.*|UGC\s*NET\s+\d{4}\s+[A-Z][A-Z &.\-]*|quiz20\.in\b.*)\s*$/i;
const QUIZ20_FOOTER =
  /quiz20\.in\s*[-–]?\s*Free mock tests?\s*&\s*more previous year papers?/gi;
const OPTION_ID = /\[Option ID\s*=\s*\d+\]/gi;
const QUESTION_ID = /\[Question ID\s*=\s*\d+\]/gi;

/**
 * Removes source-site boilerplate that leaks into extracted text: "Topic:-"
 * headers, UGC-NET cover lines, quiz20 footers and option/question ID markers.
 *
 * @param {string} text
 * @returns {string}
 */
export function stripExamBoilerplate(text) {
  if (typeof text !== "string") return text;
  const withoutFooter = text
    .replace(QUIZ20_FOOTER, " ")
    .replace(OPTION_ID, " ")
    .replace(QUESTION_ID, " ");
  return withoutFooter
    .split("\n")
    .filter((line) => !BOILERPLATE_LINE.test(line))
    .join("\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizeExamText(text) {
  return stripHindiText(
    normalizeAssertionReasonText(
      normalizeMatchListText(
        stripExamBoilerplate(normalizeWrappedExamLines(text)),
      ),
    ),
  );
}
