import { FrontsForm } from "./fronts-form.js";
import { FrontsView } from "./fronts-view.js";
import { refreshParentLinks, importFrontFiles } from "./fronts-journal.mjs";

function openFrontEditor(journalId) {
  new FrontsForm({ journalId }).render(true);
}

function openFrontView(journalId) {
  new FrontsView({ journalId }).render(true);
}

Hooks.once("init", () => {
  game.settings.register("fronts", "theme", {
    name: "FRONTS.Settings.Theme.name",
    hint: "FRONTS.Settings.Theme.hint",
    scope: "client",
    config: true,
    type: String,
    choices: {
      fantasy: "FRONTS.Settings.Theme.fantasy",
      cyberpunk: "FRONTS.Settings.Theme.cyberpunk",
      modern: "FRONTS.Settings.Theme.modern",
      "old-west": "FRONTS.Settings.Theme.old-west",
      classic: "FRONTS.Settings.Theme.classic"
    },
    default: "fantasy"
  });

  game.journalFronts = {
    open: () => new FrontsForm().render(true),
    edit: openFrontEditor,
    view: openFrontView,
    import: importFrontFiles,
    _dangerClipboard: null
  };
});

Hooks.on("renderJournalDirectory", (_app, html) => {
  const root = html instanceof HTMLElement ? html : html[0];
  if (!root) return;

  const footer = root.querySelector(".directory-footer") ?? root;

  if (!root.querySelector(".fronts-open-button")) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "fronts-open-button";
    button.innerHTML = `<i class="fas fa-scroll"></i> ${game.i18n.localize("FRONTS.Action.New")}`;
    button.addEventListener("click", () => game.journalFronts.open());
    footer.appendChild(button);
  }

  if (!root.querySelector(".fronts-import-button")) {
    const importButton = document.createElement("button");
    importButton.type = "button";
    importButton.className = "fronts-open-button fronts-import-button";
    importButton.innerHTML = `<i class="fas fa-file-import"></i> ${game.i18n.localize("FRONTS.Action.Import")}`;
    importButton.addEventListener("click", () => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,.md,.pdf";
      input.multiple = true;
      input.addEventListener("change", async () => {
        if (input.files.length) await importFrontFiles(input.files);
      });
      input.click();
    });
    footer.appendChild(importButton);
  }
});

Hooks.on("getJournalEntryContextOptions", (_directory, options) => {
  options.push({
    label: "FRONTS.Action.View",
    icon: '<i class="fas fa-eye"></i>',
    visible: (li) => !!game.journal.get(li.dataset.entryId)?.getFlag("fronts", "isFront"),
    onClick: (_event, li) => openFrontView(li.dataset.entryId)
  });
  options.push({
    label: "FRONTS.Action.Edit",
    icon: '<i class="fas fa-pen-to-square"></i>',
    visible: (li) => !!game.journal.get(li.dataset.entryId)?.getFlag("fronts", "isFront"),
    onClick: (_event, li) => openFrontEditor(li.dataset.entryId)
  });
});

Hooks.on("getHeaderControlsJournalEntrySheet", (sheet, controls) => {
  if (!sheet.document.getFlag("fronts", "isFront")) return;
  controls.unshift({
    icon: "fas fa-pen-to-square",
    label: "FRONTS.Action.Edit",
    action: "fronts-edit",
    onClick: () => openFrontEditor(sheet.document.id)
  });
});

// Deletion (core's own "Delete" menu/header action) doesn't know about Fronts' parent-link
// bookkeeping, so keep a Campaign Front's "linked adventures" list in sync from here instead
// of duplicating a Fronts-specific delete action alongside core's.
Hooks.on("deleteJournalEntry", (entry) => {
  const parentId = entry.getFlag("fronts", "parentFrontId");
  if (parentId) refreshParentLinks(parentId);
});
