import {
  DEFAULT_THEME,
  defaultState,
  localizedDangerCategories,
  localizedDooms,
  localizedMoves,
  localizedThemes,
  makeCastMember,
  makeDanger
} from "./fronts-data.mjs";
import { loadFrontState, saveFront } from "./fronts-journal.mjs";

function currentTheme(id) {
  return localizedThemes().find((t) => t.id === id) ?? localizedThemes()[0];
}

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class FrontsForm extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(options = {}) {
    super(options);
    this.formState = (options.journalId && loadFrontState(options.journalId)) || defaultState();
    try {
      if (!options.journalId) this.formState.theme = game.settings.get("fronts", "theme") ?? DEFAULT_THEME;
    } catch (err) {
      this.formState.theme = DEFAULT_THEME;
    }
  }

  static DEFAULT_OPTIONS = {
    id: "fronts-form",
    tag: "form",
    window: {
      title: "FRONTS.App.Title",
      icon: "fas fa-scroll",
      resizable: true
    },
    position: {
      width: 1040,
      height: 860
    },
    form: {
      handler: FrontsForm.#onSubmit,
      submitOnChange: false,
      closeOnSubmit: false
    },
    actions: {
      setTheme: FrontsForm.#onSetTheme,
      setCategory: FrontsForm.#onSetCategory,
      addCast: FrontsForm.#onAddCast,
      removeCast: FrontsForm.#onRemoveCast,
      openCastLink: FrontsForm.#onOpenCastLink,
      addStake: FrontsForm.#onAddStake,
      removeStake: FrontsForm.#onRemoveStake,
      addDanger: FrontsForm.#onAddDanger,
      removeDanger: FrontsForm.#onRemoveDanger,
      copyDanger: FrontsForm.#onCopyDanger,
      pasteDanger: FrontsForm.#onPasteDanger,
      selectDangerCategory: FrontsForm.#onSelectDangerCategory,
      selectDangerMove: FrontsForm.#onSelectDangerMove,
      flipDanger: FrontsForm.#onFlipDanger,
      addPortent: FrontsForm.#onAddPortent,
      removePortent: FrontsForm.#onRemovePortent,
      cancel: FrontsForm.#onCancel,
      viewFront: FrontsForm.#onViewFront
    }
  };

  static PARTS = {
    body: { template: "modules/fronts/templates/fronts-form.hbs" }
  };

  async _prepareContext(_options) {
    const dangerCategories = localizedDangerCategories();
    const dooms = localizedDooms();

    const dangers = this.formState.dangers.map((danger, index) => ({
      ...danger,
      number: index + 1,
      allPortentsDone: danger.portents.length > 0 && danger.portents.every((p) => p.done),
      moveGroups: danger.typeCategory ? dangerCategories.filter((c) => c.id === danger.typeCategory) : []
    }));

    const campaignFronts = game.journal
      .filter((j) => j.getFlag("fronts", "category") === "campaign" && j.id !== this.formState.journalId)
      .map((j) => ({ id: j.id, name: j.name }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const cast = this.formState.cast.map((member) => ({
      ...member,
      icon: member.docType === "Scene" ? "fa-map" : "fa-user"
    }));

    return {
      state: this.formState,
      cast,
      dangers,
      dangerCategories,
      dooms,
      campaignFronts,
      themes: localizedThemes(),
      themeIcon: currentTheme(this.formState.theme).icon
    };
  }

  _onRender(_context, _options) {
    for (const el of this.element.querySelectorAll("[data-field]")) {
      const eventName = ["SELECT"].includes(el.tagName) || ["checkbox", "radio"].includes(el.type) ? "change" : "input";
      el.addEventListener(eventName, this.#onFieldChange.bind(this));
    }
    // A re-render (e.g. adding a portent) rebuilds the DOM, losing the inline height a prior
    // flip set -- reapply it for any card left showing its back face.
    for (const flipEl of this.element.querySelectorAll(".fronts-danger-card-flip.fronts-is-flipped")) {
      FrontsForm.#matchHeightToFace(flipEl, flipEl.querySelector(".fronts-danger-card-back"));
    }
    for (const zone of this.element.querySelectorAll(".fronts-cast-name-drop")) {
      zone.addEventListener("dragover", this.#onCastDragOver.bind(this));
      zone.addEventListener("dragleave", this.#onCastDragLeave.bind(this));
      zone.addEventListener("drop", this.#onCastDrop.bind(this));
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

  #onFieldChange(event) {
    const el = event.currentTarget;
    const path = el.dataset.field;
    const value = el.type === "checkbox" ? el.checked : el.value;
    foundry.utils.setProperty(this.formState, path, value);

    // Hand-typing over a name that came from a dropped Actor/Scene breaks the link -- it no
    // longer reflects that document, so it goes back to being plain text.
    if (el.classList.contains("fronts-cast-name")) {
      const index = Number(el.dataset.field.match(/^cast\.(\d+)\.name$/)?.[1]);
      const member = this.formState.cast[index];
      if (member?.uuid) {
        member.uuid = "";
        member.docType = "";
        member.img = "";
        // Drop the stale avatar/link immediately rather than waiting for a re-render (which
        // would steal focus from the input the GM is still typing in).
        const zone = el.closest(".fronts-cast-name-drop");
        zone?.classList.remove("fronts-is-linked");
        zone?.querySelector(".fronts-cast-avatar-wrap, .fronts-cast-link-icon")?.remove();
      }
    }

    // Selects toggle a conditional "custom" text input, and checkboxes redraw the timeline fill, so both need a re-render.
    if (el.tagName === "SELECT" || el.type === "checkbox") this.render();
  }

  #onCastDragOver(event) {
    event.preventDefault();
    event.currentTarget.classList.add("fronts-drag-over");
  }

  #onCastDragLeave(event) {
    event.currentTarget.classList.remove("fronts-drag-over");
  }

  async #onCastDrop(event) {
    event.preventDefault();
    const zone = event.currentTarget;
    zone.classList.remove("fronts-drag-over");

    let data;
    try {
      data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    } catch (err) {
      return;
    }
    if (!["Actor", "Scene"].includes(data?.type)) return;

    const documentClass = foundry.utils.getDocumentClass(data.type);
    const doc = await documentClass.fromDropData(data);
    if (!doc) return;

    const index = Number(zone.dataset.index);
    const member = this.formState.cast[index];
    if (!member) return;

    member.name = doc.name;
    member.uuid = doc.uuid;
    member.docType = data.type;
    // Prefer the token texture for an Actor (what the GM actually sees on the board) over its
    // sidebar portrait -- unless it's a wildcard path (e.g. ".../Bandit/*", from a "random image"
    // token). Foundry only resolves that glob into a real file when placing an actual token on a
    // scene; used as a static <img> src here it just 404s, so fall back to the portrait instead.
    const tokenSrc = doc.prototypeToken?.texture?.src || "";
    const isWildcardToken = tokenSrc.includes("*") || tokenSrc.includes("?");
    member.img = data.type === "Actor"
      ? (!isWildcardToken && tokenSrc ? tokenSrc : (doc.img || ""))
      : (doc.thumb || doc.background?.src || "");
    this.render();
  }

  static async #onOpenCastLink(_event, target) {
    const index = Number(target.dataset.index);
    const uuid = this.formState.cast[index]?.uuid;
    if (!uuid) return;
    const doc = await fromUuid(uuid);
    doc?.sheet?.render(true);
  }

  static async #onSubmit(_event, _form, _formData) {
    const saved = await saveFront(this.formState);
    if (saved) this.close();
  }

  static #onCancel() {
    this.close();
  }

  static async #onViewFront() {
    const saved = await saveFront(this.formState);
    if (!saved) return;
    const journalId = this.formState.journalId;
    this.close();
    game.journalFronts.view(journalId);
  }

  static #onSetTheme(_event, target) {
    const theme = target.dataset.theme;
    this.formState.theme = theme;
    try {
      game.settings.set("fronts", "theme", theme);
    } catch (err) {
      /* settings unavailable outside a real Foundry session */
    }
    this.render();
  }

  static #onSetCategory(_event, target) {
    this.formState.category = target.dataset.category;
    this.render();
  }

  static #onAddCast() {
    this.formState.cast.push(makeCastMember());
    this.render();
  }

  static #onRemoveCast(_event, target) {
    const index = Number(target.dataset.index);
    this.formState.cast.splice(index, 1);
    if (!this.formState.cast.length) this.formState.cast.push(makeCastMember());
    this.render();
  }

  static #onAddStake() {
    this.formState.stakes.push("");
    this.render();
  }

  static #onRemoveStake(_event, target) {
    const index = Number(target.dataset.index);
    this.formState.stakes.splice(index, 1);
    if (!this.formState.stakes.length) this.formState.stakes.push("");
    this.render();
  }

  static #onAddDanger() {
    this.formState.dangers.push(makeDanger());
    this.render();
  }

  static #onRemoveDanger(_event, target) {
    const index = Number(target.dataset.dangerIndex);
    this.formState.dangers.splice(index, 1);
    if (!this.formState.dangers.length) this.formState.dangers.push(makeDanger());
    this.render();
  }

  static #onCopyDanger(_event, target) {
    const index = Number(target.dataset.dangerIndex);
    const danger = foundry.utils.deepClone(this.formState.dangers[index]);
    game.journalFronts._dangerClipboard = danger;
    try {
      navigator.clipboard?.writeText(JSON.stringify({ type: "fronts-danger", danger }));
    } catch (err) {
      /* OS clipboard unavailable (insecure context) -- in-memory clipboard above still works */
    }
    ui.notifications.info(game.i18n.localize("FRONTS.Notify.CopySuccess"));
  }

  static async #onPasteDanger() {
    let danger = game.journalFronts._dangerClipboard ?? null;
    if (!danger) {
      try {
        const parsed = JSON.parse(await navigator.clipboard.readText());
        if (parsed?.type === "fronts-danger" && parsed.danger) danger = parsed.danger;
      } catch (err) {
        danger = null;
      }
    }
    if (!danger) {
      ui.notifications.warn(game.i18n.localize("FRONTS.Notify.PasteFailure"));
      return;
    }
    const pasted = foundry.utils.deepClone(danger);
    pasted.flipped = false;
    this.formState.dangers.push(pasted);
    ui.notifications.info(game.i18n.localize("FRONTS.Notify.PasteSuccess"));
    this.render();
  }

  static #onSelectDangerCategory(_event, target) {
    const index = Number(target.dataset.dangerIndex);
    const categoryId = target.dataset.typeGroup;
    const category = localizedDangerCategories().find((c) => c.id === categoryId);
    const danger = this.formState.dangers[index];
    danger.type = category?.label ?? "";
    danger.typeCategory = categoryId;
    danger.moves = localizedMoves(categoryId);
    this.render();
  }

  static #onSelectDangerMove(_event, target) {
    const index = Number(target.dataset.dangerIndex);
    const danger = this.formState.dangers[index];
    const categoryId = target.dataset.typeGroup;
    danger.type = `${target.dataset.typeGroupLabel}: ${target.dataset.typeName}`;
    danger.typeCategory = categoryId;
    danger.impulse = target.dataset.typeImpulse;
    danger.moves = localizedMoves(categoryId);
    this.render();
  }

  static #onFlipDanger(_event, target) {
    const index = Number(target.dataset.dangerIndex);
    const danger = this.formState.dangers[index];
    danger.flipped = !danger.flipped;

    const card = target.closest(".fronts-danger-card");

    // Hand-typed name/type/impulse update formState on "input" without a re-render (to keep focus),
    // so the back face's read-only copies can go stale. Sync them here, right before the flip, instead
    // of calling this.render() -- a full re-render would rebuild the element already in its final rotated
    // state and the CSS transition would never play.
    const nameEl = card?.querySelector(".fronts-danger-back-name");
    if (nameEl) nameEl.textContent = danger.name;
    const typeEl = card?.querySelector(".fronts-danger-back-type");
    if (typeEl) typeEl.textContent = danger.type;
    const impulseEl = card?.querySelector(".fronts-danger-back-impulse-value");
    if (impulseEl) impulseEl.textContent = danger.impulse;

    const flipEl = card?.querySelector(".fronts-danger-card-flip");
    flipEl?.classList.toggle("fronts-is-flipped", danger.flipped);

    const faceClass = danger.flipped ? ".fronts-danger-card-back" : ".fronts-danger-card-front";
    FrontsForm.#matchHeightToFace(flipEl, flipEl?.querySelector(faceClass));
  }

  static #onAddPortent(_event, target) {
    const dangerIndex = Number(target.dataset.dangerIndex);
    this.formState.dangers[dangerIndex].portents.push({ text: "", done: false });
    this.render();
  }

  static #onRemovePortent(_event, target) {
    const dangerIndex = Number(target.dataset.dangerIndex);
    const portentIndex = Number(target.dataset.index);
    const portents = this.formState.dangers[dangerIndex].portents;
    portents.splice(portentIndex, 1);
    if (!portents.length) portents.push({ text: "", done: false });
    this.render();
  }
}
