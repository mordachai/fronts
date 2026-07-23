import { defaultState, localizedDooms } from "./fronts-data.mjs";
import { buildStateFromParsedFront } from "./fronts-import-shared.mjs";
import { parseMarkdownFronts } from "./fronts-markdown.mjs";
import { parsePdfFronts } from "./fronts-pdf.mjs";

const OVERVIEW_TEMPLATE = "modules/fronts/templates/journal-overview.hbs";
const MOVES_TEMPLATE = "modules/fronts/templates/journal-moves.hbs";

export async function ensureFrontsFolder() {
  const existing = game.folders.find((f) => f.type === "JournalEntry" && f.getFlag("fronts", "root"));
  if (existing) return existing;
  const folder = await Folder.create({ name: game.i18n.localize("FRONTS.Journal.FolderName"), type: "JournalEntry" });
  await folder.setFlag("fronts", "root", true);
  return folder;
}

export function resolveDoomLabel(danger) {
  if (danger.impendingDoom === "custom") return danger.customDoom || "";
  if (!danger.impendingDoom) return "";
  const doom = localizedDooms().find((d) => d.id === danger.impendingDoom);
  return doom ? `${doom.name} — ${doom.description}` : "";
}

function buildOverviewContext(formState) {
  const isCampaign = formState.category === "campaign";
  const isAdventure = formState.category === "adventure";

  let parentFrontLink = "";
  if (isAdventure && formState.parentFrontId) {
    const parent = game.journal.get(formState.parentFrontId);
    if (parent) parentFrontLink = `@UUID[JournalEntry.${parent.id}]{${parent.name}}`;
  }

  let linkedAdventureLinks = [];
  if (isCampaign && formState.journalId) {
    linkedAdventureLinks = game.journal
      .filter((j) => j.id !== formState.journalId && j.getFlag("fronts", "parentFrontId") === formState.journalId)
      .map((j) => `@UUID[JournalEntry.${j.id}]{${j.name}}`);
  }

  const dangers = formState.dangers.map((danger, index) => ({
    number: index + 1,
    name: danger.name || "",
    typeLabel: danger.type || "",
    impulse: danger.impulse || "",
    portents: (danger.portents || []).filter((p) => (p.text || "").trim()),
    doomLabel: resolveDoomLabel(danger)
  }));

  const cast = (formState.cast || [])
    .filter((m) => (m.name || "").trim())
    .map((m) => ({ ...m, nameLink: m.uuid ? `@UUID[${m.uuid}]{${m.name}}` : "" }));

  return {
    categoryLabel: game.i18n.localize(`FRONTS.Category.${formState.category}`),
    isCampaign,
    description: formState.description || "",
    cast,
    stakes: (formState.stakes || []).filter((s) => (s || "").trim()),
    dangers,
    parentFrontLink,
    linkedAdventureLinks,
    impulseLabel: `${game.i18n.localize("FRONTS.Journal.Section.Impulse")}:`,
    portentsLabel: game.i18n.localize("FRONTS.Journal.Section.Portents"),
    doomSectionLabel: `${game.i18n.localize("FRONTS.Journal.Section.Doom")}:`
  };
}

function buildMovesContext(formState) {
  return {
    dangers: formState.dangers.map((danger, index) => ({
      number: index + 1,
      name: danger.name || "",
      typeLabel: danger.type || "",
      moves: danger.moves || []
    }))
  };
}

/** Recomputes and patches a Campaign Front's overview page (its "linked adventures" list) in place. */
export async function refreshParentLinks(campaignId) {
  if (!campaignId) return;
  const campaign = game.journal.get(campaignId);
  if (!campaign) return;
  const savedState = campaign.getFlag("fronts", "data");
  if (!savedState) return;

  const overviewHtml = await foundry.applications.handlebars.renderTemplate(OVERVIEW_TEMPLATE, buildOverviewContext(savedState));
  const overviewPage = campaign.pages.contents[0];
  if (overviewPage) await overviewPage.update({ "text.content": overviewHtml });
}

/**
 * Pulls manual edits back out of the Overview journal page's HTML into the form state, for the
 * subset of fields that are plain text with a stable selector (description, cast, stakes, danger
 * names, portents). Fields rendered from derived/localized data (danger type, impending doom,
 * GM moves) are left alone -- there's no reliable way to map their displayed text back to the
 * slug it came from, so those stay editable only from the Front sheet.
 */
function applyJournalOverviewEdits(entry, state) {
  const overviewPage = entry.pages.contents[0];
  const html = overviewPage?.text?.content;
  if (!html) return state;

  const doc = new DOMParser().parseFromString(html, "text/html");

  const descriptionEl = doc.querySelector(".fronts-journal-description");
  if (descriptionEl) state.description = descriptionEl.textContent.trim();

  const castEls = doc.querySelectorAll(".fronts-journal-cast > li");
  if (castEls.length) {
    const UUID_SHORTHAND = /^@UUID\[([^\]]+)\]\{([^}]*)\}$/;
    // buildOverviewContext() drops any cast member with a blank name before rendering the
    // overview page, so castEls below can be shorter than (and out of position with) the
    // flags-derived state.cast array -- key this lookup by uuid rather than array index.
    const imgByUuid = new Map((state.cast || []).filter((m) => m.uuid).map((m) => [m.uuid, m.img || ""]));
    state.cast = Array.from(castEls).map((li) => {
      const strong = li.querySelector("strong");
      let name = strong ? strong.textContent.trim() : li.textContent.trim();
      let description = "";
      if (strong) {
        const rest = li.cloneNode(true);
        rest.querySelector("strong")?.remove();
        description = rest.textContent.trim().replace(/^—\s*/, "").trim();
      }
      // A linked cast member's <strong> content shows up in one of two forms: enriched HTML
      // (<a data-uuid="...">Name</a>) if a GM hand-edited the page in Foundry's own journal
      // editor, or the raw @UUID[...]{...} shorthand that saveFront() itself writes -- which
      // stays un-enriched in the stored page source until the page is actually rendered/viewed,
      // so it shows up here as plain text on every normal save/reload cycle.
      let uuid = strong?.querySelector("a[data-uuid]")?.dataset.uuid || "";
      const shorthand = name.match(UUID_SHORTHAND);
      if (!uuid && shorthand) {
        uuid = shorthand[1];
        name = shorthand[2];
      }
      const docType = uuid ? foundry.utils.parseUuid(uuid)?.type || "" : "";
      // The overview page never carries the avatar image -- keep whatever was already stored
      // for this linked document instead of silently wiping it on every load.
      const img = uuid ? imgByUuid.get(uuid) || "" : "";
      return { name, description, uuid, docType, img };
    });
  }

  const stakeEls = doc.querySelectorAll(".fronts-journal-stakes > li");
  if (stakeEls.length) state.stakes = Array.from(stakeEls).map((li) => li.textContent.trim());

  // Matched by the stamped data-danger-index rather than DOM position -- a GM deleting or
  // reordering a danger block by hand in the journal editor would otherwise shift every
  // subsequent block's edits onto the wrong danger's slot in state.dangers.
  doc.querySelectorAll(".fronts-journal-danger").forEach((dangerEl) => {
    const index = Number(dangerEl.dataset.dangerIndex) - 1;
    const danger = Number.isInteger(index) ? state.dangers[index] : undefined;
    if (!danger) return;

    const h3 = dangerEl.querySelector("h3");
    if (h3) danger.name = h3.textContent.trim().replace(/^\d+\.\s*/, "");

    const portentEls = dangerEl.querySelectorAll(".fronts-journal-portents > li");
    if (portentEls.length) {
      danger.portents = Array.from(portentEls).map((li) => ({
        text: li.textContent.trim(),
        done: li.classList.contains("fronts-is-done")
      }));
    }
  });

  return state;
}

/** Loads a saved Front's form state from a JournalEntry's flags, merged onto a fresh default state. */
export function loadFrontState(journalId) {
  const entry = game.journal.get(journalId);
  const saved = entry?.getFlag("fronts", "data");
  if (!saved) return null;
  const merged = foundry.utils.mergeObject(defaultState(), saved, { inplace: false });
  // Always trust the JournalEntry we actually loaded over whatever id happens to be saved in its
  // own flags -- that saved value can go stale (e.g. importing a Front's exported JSON into a
  // blank entry keeps the blank entry's real id but copies the file's id into flags verbatim).
  // A stale id here is what makes saveFront() think a Front doesn't exist yet and create a
  // duplicate instead of updating it.
  merged.journalId = entry.id;
  return applyJournalOverviewEdits(entry, merged);
}

/** Imports one Front JournalEntry export file (see importFrontFiles() for why keepId is used). */
async function importJsonFrontFile(file, folder) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (err) {
    ui.notifications.error(game.i18n.format("FRONTS.Notify.ImportParseFailure", { file: file.name }));
    return { imported: 0, skipped: 0 };
  }

  if (!data?.flags?.fronts?.isFront) {
    ui.notifications.warn(game.i18n.format("FRONTS.Notify.ImportNotAFront", { file: file.name }));
    return { imported: 0, skipped: 0 };
  }

  if (data._id && game.journal.has(data._id)) return { imported: 0, skipped: 1 };

  data.folder ??= folder.id;
  try {
    await JournalEntry.create(data, { keepId: true });
  } catch (err) {
    console.error("Fronts | Failed to import JSON Front", file.name, err);
    ui.notifications.error(game.i18n.format("FRONTS.Notify.ImportSaveFailure", { file: file.name }));
    return { imported: 0, skipped: 1 };
  }
  return { imported: 1, skipped: 0 };
}

/** Imports every Front found in a Markdown file (see fronts-markdown.mjs for the expected convention). */
async function importMarkdownFrontFile(file) {
  const parsedFronts = parseMarkdownFronts(await file.text());
  if (!parsedFronts.length) {
    ui.notifications.warn(game.i18n.format("FRONTS.Notify.ImportNoFrontsFound", { file: file.name }));
    return 0;
  }
  for (const parsed of parsedFronts) await saveFront(buildStateFromParsedFront(parsed), { silent: true });
  return parsedFronts.length;
}

/** Imports every Front found in a fillable Fronts worksheet PDF (see fronts-pdf.mjs). */
async function importPdfFrontFile(file) {
  let parsedFronts;
  try {
    parsedFronts = await parsePdfFronts(await file.arrayBuffer());
  } catch (err) {
    console.error("Fronts | Failed to parse PDF", err);
    ui.notifications.error(game.i18n.format("FRONTS.Notify.ImportParseFailure", { file: file.name }));
    return 0;
  }
  if (!parsedFronts.length) {
    ui.notifications.warn(game.i18n.format("FRONTS.Notify.ImportNoFrontsFound", { file: file.name }));
    return 0;
  }
  for (const parsed of parsedFronts) await saveFront(buildStateFromParsedFront(parsed), { silent: true });
  if (parsedFronts.some((f) => f.layoutWarning)) {
    ui.notifications.warn(game.i18n.format("FRONTS.Notify.ImportLayoutWarning", { file: file.name }));
  }
  return parsedFronts.length;
}

/**
 * Imports Fronts from a mix of files: JSON (a Front JournalEntry export, the shape core's own
 * "Export Data" produces), Markdown (see fronts-markdown.mjs for the expected convention), or a
 * fillable Fronts worksheet PDF (see fronts-pdf.mjs). Dispatches per file by extension.
 * @param {FileList|File[]} files
 * @returns {Promise<{imported: number, skipped: number}>}
 */
export async function importFrontFiles(files) {
  let folder;
  try {
    folder = await ensureFrontsFolder();
  } catch (err) {
    console.error("Fronts | Failed to prepare the Fronts folder", err);
    ui.notifications.error(game.i18n.format("FRONTS.Notify.ImportSaveFailure", { file: files[0]?.name ?? "" }));
    return { imported: 0, skipped: files.length };
  }

  let imported = 0;
  let skipped = 0;

  for (const file of files) {
    const extension = file.name.split(".").pop()?.toLowerCase();

    try {
      if (extension === "json") {
        const result = await importJsonFrontFile(file, folder);
        imported += result.imported;
        skipped += result.skipped;
      } else if (extension === "md") {
        imported += await importMarkdownFrontFile(file);
      } else if (extension === "pdf") {
        imported += await importPdfFrontFile(file);
      } else {
        ui.notifications.warn(game.i18n.format("FRONTS.Notify.ImportUnsupportedType", { file: file.name }));
        skipped++;
      }
    } catch (err) {
      // Defense in depth: each importer above already handles its own expected failure modes,
      // so reaching here means something unexpected happened. Report it and move on to the next
      // file rather than aborting the whole batch.
      console.error("Fronts | Unexpected error importing file", file.name, err);
      ui.notifications.error(game.i18n.format("FRONTS.Notify.ImportSaveFailure", { file: file.name }));
      skipped++;
    }
  }

  if (imported) ui.notifications.info(game.i18n.format("FRONTS.Notify.ImportSuccess", { count: imported }));
  if (skipped) ui.notifications.warn(game.i18n.format("FRONTS.Notify.ImportSkipped", { count: skipped }));
  return { imported, skipped };
}

/** Creates or updates the JournalEntry backing a Front. Returns true on success, false if validation failed. */
export async function saveFront(formState, { silent = false } = {}) {
  const name = (formState.name || "").trim();
  if (!name) {
    ui.notifications.warn(game.i18n.localize("FRONTS.Notify.NameRequired"));
    return false;
  }

  let entry = formState.journalId ? game.journal.get(formState.journalId) : null;
  let previousParentId = "";

  if (entry) {
    previousParentId = entry.getFlag("fronts", "parentFrontId") || "";
    // Belt-and-suspenders alongside loadFrontState()'s own correction: whatever id formState
    // carries, the entry we're about to update is the source of truth for its own id.
    formState.journalId = entry.id;
  } else {
    // Pre-generate the id so the flag data saved below (which embeds formState, including
    // journalId, as a snapshot) already points at the entry it's about to be saved on --
    // otherwise a freshly-created Front would save its own journalId as null, and reopening
    // it via Edit would lose the link and create a duplicate on the next save.
    formState.journalId = foundry.utils.randomID();
  }

  let overviewHtml, movesHtml;
  try {
    overviewHtml = await foundry.applications.handlebars.renderTemplate(OVERVIEW_TEMPLATE, buildOverviewContext(formState));
    movesHtml = await foundry.applications.handlebars.renderTemplate(MOVES_TEMPLATE, buildMovesContext(formState));
  } catch (err) {
    console.error("Fronts | Failed to render Front templates", err);
    ui.notifications.error(game.i18n.format("FRONTS.Notify.SaveFailure", { name }));
    return false;
  }

  const movesPageName = `${name} — ${game.i18n.localize("FRONTS.Journal.MovesSuffix")}`;
  const newParentId = formState.category === "adventure" ? (formState.parentFrontId || "") : "";

  const flags = {
    fronts: {
      isFront: true,
      category: formState.category,
      parentFrontId: newParentId,
      data: formState
    }
  };

  try {
    if (entry) {
      await entry.update({ name, flags });
      const [overviewPage, movesPage] = entry.pages.contents;
      if (overviewPage) await overviewPage.update({ name, "text.content": overviewHtml, "text.format": CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML });
      if (movesPage) await movesPage.update({ name: movesPageName, "text.content": movesHtml, "text.format": CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML });
    } else {
      const folder = await ensureFrontsFolder();
      entry = await JournalEntry.create(
        {
          _id: formState.journalId,
          name,
          folder: folder.id,
          flags,
          pages: [
            { name, type: "text", text: { content: overviewHtml, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML } },
            { name: movesPageName, type: "text", text: { content: movesHtml, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML } }
          ]
        },
        { keepId: true }
      );
    }
  } catch (err) {
    console.error("Fronts | Failed to save Front", err);
    ui.notifications.error(game.i18n.format("FRONTS.Notify.SaveFailure", { name }));
    return false;
  }

  // Refreshing the linked-adventures list on affected Campaign Fronts is a secondary bookkeeping
  // step -- the Front itself already saved successfully above, so a failure here shouldn't be
  // reported as a save failure, just logged.
  try {
    if (previousParentId && previousParentId !== newParentId) await refreshParentLinks(previousParentId);
    await refreshParentLinks(newParentId);
  } catch (err) {
    console.error("Fronts | Failed to refresh linked Campaign Front", err);
  }

  if (!silent) ui.notifications.info(game.i18n.format("FRONTS.Notify.SaveSuccess", { name }));
  return true;
}
