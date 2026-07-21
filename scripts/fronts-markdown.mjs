// Imports Fronts from a hand-authored Markdown convention:
//
// # Front Name
//
// ## Description
// Free text, one or more lines.
//
// ## Cast
// - Name — description
// - Name with no description
//
// ## Stakes
// - A stake, phrased as a question
//
// ### Danger: Danger Name
// - Type: freeform danger type
// - Impulse: freeform impulse
// - Impending Doom: freeform doom text
// - Portents:
//   - An undone portent
//   - [x] A portent already marked done
//
// A single file may contain several "# " Fronts; each becomes its own imported Front.

import { splitNameDescription } from "./fronts-import-shared.mjs";

const FRONT_HEADING = /^#\s+(.+)$/;
const SECTION_HEADING = /^##\s+(.+)$/;
const DANGER_HEADING = /^###\s+Danger:\s*(.+)$/i;
const BULLET = /^-\s+(.+)$/;
const NESTED_BULLET = /^\s+-\s+(.+)$/;
const CHECKBOX_BULLET = /^\[( |x|X)\]\s*(.+)$/;
const DANGER_FIELD = /^(Type|Impulse|Impending Doom)\s*:\s*(.*)$/i;

/**
 * Splits a block of lines into [headingLine, bodyLines][] for a given heading regex. Any line
 * matching a boundaryRegex ends the current section's body without starting a new one -- used so
 * e.g. a "## Stakes" section's body doesn't run on and swallow the "### Danger:" blocks below it.
 */
function splitOnHeading(lines, headingRegex, boundaryRegexes = []) {
  const sections = [];
  let current = null;
  for (const line of lines) {
    const match = headingRegex.exec(line);
    if (match) {
      current = { heading: match[1], body: [] };
      sections.push(current);
      continue;
    }
    if (current && boundaryRegexes.some((re) => re.test(line))) {
      current = null;
      continue;
    }
    if (current) current.body.push(line);
  }
  return sections;
}

function parseCastSection(bodyLines) {
  return bodyLines
    .map((line) => BULLET.exec(line)?.[1])
    .filter(Boolean)
    .map((line) => splitNameDescription(line));
}

function parseStakesSection(bodyLines) {
  return bodyLines
    .map((line) => BULLET.exec(line)?.[1])
    .filter(Boolean)
    .map((line) => line.trim());
}

function parseDangerSection(headingName, bodyLines) {
  const danger = { name: headingName.trim(), type: "", impulse: "", customDoom: "", portents: [] };
  let inPortents = false;

  for (const line of bodyLines) {
    if (/^-\s+Portents\s*:?\s*$/i.test(line)) {
      inPortents = true;
      continue;
    }
    const nested = NESTED_BULLET.exec(line);
    if (inPortents && nested) {
      const raw = nested[1].trim();
      const checkbox = CHECKBOX_BULLET.exec(raw);
      if (checkbox) danger.portents.push({ text: checkbox[2].trim(), done: checkbox[1].toLowerCase() === "x" });
      else danger.portents.push({ text: raw, done: false });
      continue;
    }

    const bullet = BULLET.exec(line);
    if (!bullet) continue;
    inPortents = false;
    const field = DANGER_FIELD.exec(bullet[1]);
    if (!field) continue;
    const [, key, value] = field;
    if (/type/i.test(key)) danger.type = value.trim();
    else if (/impulse/i.test(key)) danger.impulse = value.trim();
    else if (/impending doom/i.test(key)) danger.customDoom = value.trim();
  }

  return danger;
}

function parseFrontBody(bodyLines) {
  const sections = splitOnHeading(bodyLines, SECTION_HEADING, [DANGER_HEADING]);
  const front = { name: "", description: "", cast: [], stakes: [], dangers: [] };

  for (const section of sections) {
    if (/^description$/i.test(section.heading)) {
      front.description = section.body.join("\n").trim();
    } else if (/^cast$/i.test(section.heading)) {
      front.cast = parseCastSection(section.body);
    } else if (/^stakes$/i.test(section.heading)) {
      front.stakes = parseStakesSection(section.body);
    }
  }

  // Dangers are "### " headings, one level below the "## " sections split above, so scan the raw
  // body lines directly rather than nesting inside the section split.
  const dangerSections = splitOnHeading(bodyLines, DANGER_HEADING);
  front.dangers = dangerSections.map((s) => parseDangerSection(s.heading, s.body));

  return front;
}

/**
 * Parses a Markdown file into an array of parsed-front objects (see fronts-import-shared.mjs),
 * one per top-level "# " heading found.
 * @param {string} text
 * @returns {object[]}
 */
export function parseMarkdownFronts(text) {
  const lines = text.split(/\r?\n/);
  const frontSections = splitOnHeading(lines, FRONT_HEADING);

  return frontSections
    .map((section) => ({ ...parseFrontBody(section.body), name: section.heading.trim() }))
    .filter((front) => front.name);
}
