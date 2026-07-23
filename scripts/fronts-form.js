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
  #draggedPortent = null;
  #dragOverNode = null;
  #dragOverBefore = null;
  // Snapshotted once at dragstart (before any indicator margin/outline touches the DOM) so
  // dragover math always compares against the list's original layout, never against a target
  // node's own rect after its drop-indicator margin has already shifted it.
  #portentDragNodes = null;
  #portentDragTimeline = null;
  // Keyed by the <details> picker element so a "toggle" close can find its menu again even
  // after an open moved that menu out to the app root (see #onTypePickerToggle).
  #dangerTypeMenus = new WeakMap();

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
    for (const node of this.element.querySelectorAll(".fronts-timeline-node[data-danger-index]")) {
      node.querySelector(".fronts-node-grip")?.addEventListener("dragstart", this.#onPortentDragStart.bind(this));
      node.querySelector(".fronts-node-grip")?.addEventListener("dragend", this.#onPortentDragEnd.bind(this));
    }
    // Listening on the whole timeline (rather than per-node) means dragover events bubbling up
    // from the doom node, or from any padding above the first / below the last portent, still
    // land here -- so there's no dead zone at the top/bottom edges where nothing catches the drag.
    for (const timeline of this.element.querySelectorAll(".fronts-portent-timeline")) {
      timeline.addEventListener("dragover", this.#onPortentDragOver.bind(this));
      timeline.addEventListener("dragleave", this.#onPortentDragLeave.bind(this));
      timeline.addEventListener("drop", this.#onPortentDrop.bind(this));
    }
    for (const picker of this.element.querySelectorAll(".fronts-danger-type-picker")) {
      const menu = picker.querySelector(".fronts-danger-type-menu");
      if (!menu) continue;
      this.#dangerTypeMenus.set(picker, menu);
      picker.addEventListener("toggle", this.#onTypePickerToggle.bind(this));
    }
  }

  /** Danger cards clip overflow and set `perspective` for the flip animation, which traps an
   *  absolutely-positioned menu inside the card's bounds -- with three cards in a row there's no
   *  room for the related-move list to open into. On open, detach the menu to `.fronts-form` (the
   *  element carrying the theme's CSS custom properties -- appending any higher would leave
   *  `var(--surface)` etc. unresolved and render the menu's background transparent) and position
   *  it with `absolute` coordinates measured against that same element's own box -- NOT `fixed`
   *  with viewport coordinates, since Foundry's window chrome puts a transform/contain ancestor
   *  between here and the viewport that silently redefines what `fixed` is relative to and made
   *  the menu jump to the wrong spot on screen. On close, put it back inside the <details> where
   *  the template expects it. */
  #onTypePickerToggle(event) {
    const picker = event.currentTarget;
    const menu = this.#dangerTypeMenus.get(picker);
    if (!menu) return;

    if (!picker.open) {
      picker.appendChild(menu);
      menu.classList.remove("fronts-menu-floating");
      menu.style.top = "";
      menu.style.left = "";
      return;
    }

    const root = picker.closest(".fronts-form") ?? this.element;
    root.appendChild(menu);
    menu.classList.add("fronts-menu-floating");
    const rootRect = root.getBoundingClientRect();
    const anchor = picker.querySelector(":scope > summary").getBoundingClientRect();
    const gap = 6;
    const left = Math.max(
      8,
      Math.min(anchor.right - rootRect.left - menu.offsetWidth, rootRect.width - menu.offsetWidth - 8)
    );
    let top = anchor.bottom - rootRect.top + gap;
    if (
      anchor.bottom + menu.offsetHeight > rootRect.bottom - 8 &&
      anchor.top - menu.offsetHeight - gap >= rootRect.top
    ) {
      top = anchor.top - rootRect.top - menu.offsetHeight - gap;
    }
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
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

  #onPortentDragStart(event) {
    const node = event.currentTarget.closest(".fronts-timeline-node");
    const timeline = node.closest(".fronts-portent-timeline");
    this.#draggedPortent = { dangerIndex: Number(node.dataset.dangerIndex), index: Number(node.dataset.index) };
    event.dataTransfer.effectAllowed = "move";
    node.classList.add("fronts-portent-dragging");

    // Snapshot every real portent node's geometry now, before any drop-indicator margin gets
    // applied -- dragover below reads from this fixed list instead of live rects, so a target's
    // own indicator-induced shift can never feed back into where we think the pointer is relative
    // to it. It also gives the whole timeline (including the doom node's box and any padding
    // above/below it) a well-defined nearest-node answer, with no un-covered dead zones.
    this.#portentDragTimeline = timeline;
    this.#portentDragNodes = [...timeline.querySelectorAll(".fronts-timeline-node[data-index]")].map((n) => ({
      node: n,
      rect: n.getBoundingClientRect()
    }));

    // draggable="true" only lives on the small grip, so the browser's default drag image would
    // just be a snapshot of that tiny icon. Build a translucent snapshot of the whole row instead
    // and hand that to setDragImage so the card itself follows the cursor.
    const rect = node.getBoundingClientRect();
    const ghost = node.cloneNode(true);
    ghost.classList.remove(
      "fronts-portent-dragging",
      "fronts-portent-drop-before",
      "fronts-portent-drop-after",
      "fronts-portent-drop-target"
    );
    ghost.style.position = "fixed";
    ghost.style.top = "-9999px";
    ghost.style.left = "-9999px";
    ghost.style.width = `${rect.width}px`;
    ghost.style.opacity = "0.6";
    ghost.style.pointerEvents = "none";
    ghost.style.margin = "0";
    // cloneNode copies HTML attributes, not live IDL properties -- an input the GM typed into
    // without triggering a re-render since would otherwise show its stale initial value on the ghost.
    const sourceFields = node.querySelectorAll("input, select");
    const ghostFields = ghost.querySelectorAll("input, select");
    sourceFields.forEach((field, i) => {
      if (field.type === "checkbox") ghostFields[i].checked = field.checked;
      else ghostFields[i].value = field.value;
    });
    // Appended under this.element (not document.body) because the theme's colors are custom
    // properties scoped to .fronts-form -- outside that subtree the ghost would inherit none of
    // them and render unstyled.
    this.element.appendChild(ghost);
    event.dataTransfer.setDragImage(ghost, event.clientX - rect.left, event.clientY - rect.top);
    // The browser reads the drag image synchronously when setDragImage is called, so the clone
    // can be torn down right after -- keeping it any longer would just leave a stray DOM node.
    requestAnimationFrame(() => ghost.remove());
  }

  #onPortentDragEnd(_event) {
    this.#resetPortentDragState();
  }

  #resetPortentDragState() {
    this.#portentDragTimeline
      ?.querySelectorAll(".fronts-portent-dragging, .fronts-portent-drop-before, .fronts-portent-drop-after, .fronts-portent-drop-target")
      .forEach((el) =>
        el.classList.remove(
          "fronts-portent-dragging",
          "fronts-portent-drop-before",
          "fronts-portent-drop-after",
          "fronts-portent-drop-target"
        )
      );
    this.#draggedPortent = null;
    this.#dragOverNode = null;
    this.#dragOverBefore = null;
    this.#portentDragNodes = null;
    this.#portentDragTimeline = null;
  }

  #onPortentDragOver(event) {
    const timeline = event.currentTarget;
    // Only react on the timeline the drag actually started in -- this both scopes reordering to
    // the dragged portent's own danger card and skips the (harmless) listener on every other card.
    if (!this.#draggedPortent || timeline !== this.#portentDragTimeline) return;
    event.preventDefault();

    // Find whichever snapshotted node's vertical midpoint the pointer is above; falling past the
    // last one leaves it targeting that last node with before = false ("after the last portent").
    // Because bubbling brings dragover here from anywhere in the timeline -- the doom node's box,
    // any padding above the first node -- there's no child element whose absence would leave a
    // dead zone the way per-node listeners did.
    let target = this.#portentDragNodes[0];
    let before = true;
    for (const entry of this.#portentDragNodes) {
      const mid = entry.rect.top + entry.rect.height / 2;
      target = entry;
      before = event.clientY < mid;
      if (before) break;
    }

    if (target.node === this.#dragOverNode && before === this.#dragOverBefore) return;
    this.#portentDragNodes.forEach((entry) =>
      entry.node.classList.remove("fronts-portent-drop-before", "fronts-portent-drop-after", "fronts-portent-drop-target")
    );
    target.node.classList.add(before ? "fronts-portent-drop-before" : "fronts-portent-drop-after", "fronts-portent-drop-target");
    this.#dragOverNode = target.node;
    this.#dragOverBefore = before;
  }

  #onPortentDragLeave(event) {
    const timeline = event.currentTarget;
    // Moving over a child element still fires dragleave on the timeline too -- only treat it as a
    // real exit once the pointer has actually left the timeline's own box.
    if (timeline.contains(event.relatedTarget)) return;
    this.#portentDragNodes?.forEach((entry) =>
      entry.node.classList.remove("fronts-portent-drop-before", "fronts-portent-drop-after", "fronts-portent-drop-target")
    );
    this.#dragOverNode = null;
    this.#dragOverBefore = null;
  }

  #onPortentDrop(event) {
    event.preventDefault();
    const timeline = event.currentTarget;
    const dragged = this.#draggedPortent;
    const targetNode = this.#dragOverNode;
    const before = this.#dragOverBefore;
    this.#resetPortentDragState();
    if (!dragged || !targetNode || timeline !== targetNode.closest(".fronts-portent-timeline")) return;

    const dangerIndex = dragged.dangerIndex;
    const targetIndex = Number(targetNode.dataset.index);
    const dropAt = before ? targetIndex : targetIndex + 1;
    if (dropAt === dragged.index || dropAt === dragged.index + 1) return;

    const portents = this.formState.dangers[dangerIndex].portents;
    const [moved] = portents.splice(dragged.index, 1);
    // Removing the dragged item shifts every later index down by one, so a drop target that was
    // after it needs the same shift applied before re-inserting.
    portents.splice(dragged.index < dropAt ? dropAt - 1 : dropAt, 0, moved);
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
