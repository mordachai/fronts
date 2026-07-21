// Helpers shared by the Markdown and PDF Front importers (fronts-markdown.mjs, fronts-pdf.mjs).
// Both parsers produce the same plain-object shape:
//   { name, description, cast: [{name, description}], stakes: [string],
//     dangers: [{name, type, impulse, customDoom, portents: [{text, done}]}] }
// which buildStateFromParsedFront() below maps onto the Front form state from fronts-data.mjs.

import { defaultState, makeCastMember, makeDanger, makePortents } from "./fronts-data.mjs";

/** Splits a "Name — description" cast/line on an em/en dash. Falls back to no split. */
export function splitNameDescription(line) {
  const match = /^(.*?)\s+[—–]\s+(.*)$/.exec(line.trim());
  if (match) return { name: match[1].trim(), description: match[2].trim() };
  return { name: line.trim(), description: "" };
}

/** Builds a full Front form state (see defaultState() in fronts-data.mjs) from a parsed front object. */
export function buildStateFromParsedFront(parsed) {
  const state = defaultState();
  state.category = "adventure";
  state.name = (parsed.name || "").trim();
  state.description = (parsed.description || "").trim();

  state.cast = parsed.cast?.length
    ? parsed.cast.map((c) => ({ ...makeCastMember(), name: c.name || "", description: c.description || "" }))
    : [makeCastMember()];

  state.stakes = parsed.stakes?.length ? parsed.stakes : [""];

  state.dangers = parsed.dangers?.length
    ? parsed.dangers.map((d) => ({
        ...makeDanger(),
        name: d.name || "",
        type: d.type || "",
        impulse: d.impulse || "",
        impendingDoom: d.customDoom ? "custom" : "",
        customDoom: d.customDoom || "",
        portents: d.portents?.length ? d.portents.map((p) => ({ text: p.text || "", done: !!p.done })) : makePortents()
      }))
    : Array.from({ length: 2 }, () => makeDanger());

  return state;
}
