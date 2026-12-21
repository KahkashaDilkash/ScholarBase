import { MAX_SYNTH_PAPER_TEXT } from "./constants";

export interface PaperSectionChunk {
  heading: string;
  body: string;
}

const REFERENCE_HEADING_RE =
  /^\s*(?:\d+\.?\s*)?(?:references|bibliography|works\s+cited|literature\s+cited|acknowledg(?:e)?ments?|funding|conflict(?:s)?\s+of\s+interest|author\s+contributions?)\s*$/i;

// Avoid nested quantifiers here: `(?:[IVX\d]+\.?(?:\d+\.?)*\s+)?` backtracks
// exponentially on long numeric lines (tables/ToC), freezing the event loop.
const SECTION_HEADING_RE =
  /^\s*(?:[IVX\d]+(?:\.\d+)*\.?\s+)?(abstract|summary|introduction|background|literature\s+review|theoretical\s+(?:framework|background)|hypothes[ei]s(?:\s+development)?|method(?:ology|s)?|research\s+(?:design|methodology|methods)|data(?:\s+and\s+methodology)?|materials?\s+and\s+methods|empirical\s+(?:analysis|results)|results?(?:\s+and\s+discussion)?|findings|discussion|conclusion(?:s)?(?:\s+and\s+(?:implications|future\s+research))?|limitations?)\s*:?\s*$/i;
const MAX_HEADING_LINE_LENGTH = 80;

/**
 * Split extracted academic paper text into semantic sections and strip
 * trailing References / Bibliography / Acknowledgments to cut Gemini token
 * usage by ~35-45% and reduce noise.
 */
export function chunkAcademicSections(rawText: string): {
  cleanedText: string;
  sections: PaperSectionChunk[];
  strippedReferences: boolean;
} {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return { cleanedText: "", sections: [], strippedReferences: false };
  }

  const lines = normalized.split("\n");
  const sections: PaperSectionChunk[] = [];
  let currentHeading = "Overview";
  let buffer: string[] = [];
  let strippedReferences = false;

  const pushCurrent = () => {
    const body = buffer.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (body) {
      sections.push({ heading: currentHeading, body });
    }
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    // Only treat References/Bibliography as end-of-paper section if past the first 25% of lines
    if (
      i > lines.length * 0.25 &&
      line.length <= MAX_HEADING_LINE_LENGTH &&
      REFERENCE_HEADING_RE.test(line)
    ) {
      pushCurrent();
      strippedReferences = true;
      break;
    }

    const headingMatch =
      line.length <= MAX_HEADING_LINE_LENGTH ? line.match(SECTION_HEADING_RE) : null;
    if (headingMatch) {
      pushCurrent();
      currentHeading = headingMatch[1].replace(/\s+/g, " ").trim();
      continue;
    }

    buffer.push(lines[i]);
  }

  if (!strippedReferences) {
    pushCurrent();
  }

  let assembled = sections
    .map((s) => `## ${s.heading}\n${s.body}`)
    .join("\n\n")
    .trim();

  if (assembled.length > MAX_SYNTH_PAPER_TEXT) {
    // Preserve high-signal sections (Abstract, Method, Results, Conclusion) if oversized
    const prioritySections = sections.filter((s) =>
      /abstract|method|data|sample|result|finding|discussion|conclusion|limitation/i.test(
        s.heading,
      ),
    );
    const prioritized =
      prioritySections.length > 0
        ? prioritySections.map((s) => `## ${s.heading}\n${s.body}`).join("\n\n")
        : assembled;
    assembled = prioritized.slice(0, MAX_SYNTH_PAPER_TEXT);
  }

  return {
    cleanedText: assembled,
    sections,
    strippedReferences,
  };
}
