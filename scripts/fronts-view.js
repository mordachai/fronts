import { localizedThemes } from "./fronts-data.mjs";
import { loadFrontState, resolveDoomLabel, saveFront } from "./fronts-journal.mjs";

function currentTheme(id) {
  return localizedThemes().find((t) => t.id === id) ?? localizedThemes()[0];
}

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Read-only display of a saved Front, with quick actions (theme, portent progress) that persist immediately. */
export class FrontsView extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(options = {}) {
    super(options);
    this.formState = loadFrontState(options.journalId);
  }

  static DEFAULT_OPTIONS = {
    id: "fronts-view",
    window: {
      title: "FRONTS.App.ViewTitle",
      icon: "fas fa-scroll",
      resizable: true
    },
    position: {
      width: 1040,
      height: 860
    },
    actions: {
      setTheme: FrontsView.#onSetTheme,
      flipDanger: FrontsView.#onFlipDanger,
      openLinked: FrontsView.#onOpenLinked,
      openCastLink: FrontsView.#onOpenCastLink,
      editFront: FrontsView.#onEditFront
    }
  };

  static PARTS = {
    body: { template: "modules/fronts/templates/fronts-view.hbs" }
  };

  get title() {
    return this.formState?.name || game.i18n.localize("FRONTS.App.ViewTitle");
  }

  _onRender(_context, _options) {
    for (const el of this.element.querySelectorAll("[data-portent-toggle]")) {
      el.addEventListener("change", this.#onTogglePortent.bind(this));
    }
    // A re-render (e.g. from toggling a portent) rebuilds the DOM, losing the inline height a
    // prior flip set -- reapply it for any card left showing its back face.
    for (const flipEl of this.element.querySelectorAll(".fronts-danger-card-flip.fronts-is-flipped")) {
      FrontsView.#matchHeightToFace(flipEl, flipEl.querySelector(".fronts-danger-card-back"));
    }
  }

  /** The back face is absolutely positioned (so it can overlay the front for the 3D flip) and
   *  sized with `height: fit-content`, so it never contributes to the flip container's own
   *  height on its own. Set that height explicitly to whichever face is showing so the card --
   *  and the flex-wrap row it's in -- grows or shrinks to match, pushing later cards down
   *  instead of letting a tall back face overflow on top of them. */
  static #matchHeightToFace(flipEl, face) {
    if (flipEl && face) flipEl.style.height = `${face.offsetHeight}px`;
  }

  async #onTogglePortent(event) {
    const el = event.currentTarget;
    const dangerIndex = Number(el.dataset.dangerIndex);
    const portentIndex = Number(el.dataset.index);
    const portent = this.formState.dangers[dangerIndex].portents[portentIndex];
    portent.done = el.checked;
    await saveFront(this.formState, { silent: true });
    this.render();
  }

  async _prepareContext(_options) {
    const dangers = this.formState.dangers.map((danger, index) => ({
      ...danger,
      number: index + 1,
      allPortentsDone: danger.portents.length > 0 && danger.portents.every((p) => p.done),
      doomLabel: resolveDoomLabel(danger)
    }));

    let parentFront = null;
    if (this.formState.category === "adventure" && this.formState.parentFrontId) {
      const parent = game.journal.get(this.formState.parentFrontId);
      if (parent) parentFront = { id: parent.id, name: parent.name };
    }

    const isCampaign = this.formState.category === "campaign";
    let linkedAdventures = [];
    if (isCampaign && this.formState.journalId) {
      linkedAdventures = game.journal
        .filter((j) => j.id !== this.formState.journalId && j.getFlag("fronts", "parentFrontId") === this.formState.journalId)
        .map((j) => ({ id: j.id, name: j.name }))
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    return {
      state: this.formState,
      dangers,
      parentFront,
      isCampaign,
      linkedAdventures,
      categoryLabel: game.i18n.localize(`FRONTS.Category.${this.formState.category}`),
      categoryIcon: isCampaign ? "fa-globe" : "fa-map",
      themes: localizedThemes(),
      themeIcon: currentTheme(this.formState.theme).icon
    };
  }

  static #onSetTheme(_event, target) {
    const theme = target.dataset.theme;
    this.formState.theme = theme;
    try {
      game.settings.set("fronts", "theme", theme);
    } catch (err) {
      /* settings unavailable outside a real Foundry session */
    }
    saveFront(this.formState, { silent: true });
    this.render();
  }

  static #onFlipDanger(_event, target) {
    const index = Number(target.dataset.dangerIndex);
    const danger = this.formState.dangers[index];
    danger.flipped = !danger.flipped;

    const flipEl = target.closest(".fronts-danger-card")?.querySelector(".fronts-danger-card-flip");
    flipEl?.classList.toggle("fronts-is-flipped", danger.flipped);

    const faceClass = danger.flipped ? ".fronts-danger-card-back" : ".fronts-danger-card-front";
    FrontsView.#matchHeightToFace(flipEl, flipEl?.querySelector(faceClass));
  }

  static #onOpenLinked(_event, target) {
    const journalId = target.dataset.journalId;
    this.close();
    game.journalFronts.view(journalId);
  }

  static async #onOpenCastLink(_event, target) {
    const uuid = target.dataset.uuid;
    if (!uuid) return;
    const doc = await fromUuid(uuid);
    doc?.sheet?.render(true);
  }

  static #onEditFront() {
    const journalId = this.formState.journalId;
    this.close();
    game.journalFronts.edit(journalId);
  }
}
