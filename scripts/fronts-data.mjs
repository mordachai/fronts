// Static reference data for Fronts, keyed by stable English slugs.
// Display text lives in lang/en.json + lang/pt-BR.json under FRONTS.DangerCategory / FRONTS.DangerType / FRONTS.DangerMoves / FRONTS.Doom.
// Slugs must never change once shipped -- they're what gets persisted to saved Fronts.

export const DANGER_CATEGORIES = [
  {
    id: "ambitious-organizations",
    moveCount: 8,
    types: ["deviant-good", "thieves-guild", "cult", "religious-organization", "corrupt-government", "cabal"]
  },
  {
    id: "planar-forces",
    moveCount: 8,
    types: ["god", "demon-prince", "elemental-lord", "force-of-chaos", "choir-of-angels", "construct-of-order"]
  },
  {
    id: "arcane-enemies",
    moveCount: 7,
    types: ["lords-of-the-undead", "power-mad-wizards", "sentient-artifact", "ancestral-curse", "the-chosen-one", "dragon"]
  },
  {
    id: "hordes",
    moveCount: 9,
    types: ["nomadic-barbarians", "humanoid-creatures", "underworld-dwellers", "undead-plague"]
  },
  {
    id: "cursed-places",
    moveCount: 10,
    types: ["abandoned-tower", "blighted-land", "elemental-vortex", "portal-of-darkness", "shadowlands", "place-of-power"]
  }
];

export const IMPENDING_DOOMS = [
  "tyranny",
  "pestilence",
  "destruction",
  "usurpation",
  "impoverishment",
  "rampant-chaos"
];

export const THEMES = [
  { id: "fantasy", icon: "fa-dragon" },
  { id: "cyberpunk", icon: "fa-bolt" },
  { id: "modern", icon: "fa-circle-half-stroke" },
  { id: "old-west", icon: "fa-hat-cowboy" },
  { id: "classic", icon: "fa-book" }
];

export const DEFAULT_THEME = "fantasy";
export const MOVES_PER_DANGER = 10;

function categoryById(categoryId) {
  return DANGER_CATEGORIES.find((c) => c.id === categoryId);
}

/** All danger categories with localized labels and their localized types (name + impulse). */
export function localizedDangerCategories() {
  return DANGER_CATEGORIES.map((category) => ({
    id: category.id,
    label: game.i18n.localize(`FRONTS.DangerCategory.${category.id}.label`),
    types: category.types.map((typeId) => ({
      id: typeId,
      name: game.i18n.localize(`FRONTS.DangerType.${typeId}.name`),
      impulse: game.i18n.localize(`FRONTS.DangerType.${typeId}.impulse`)
    }))
  }));
}

/** Localized display name for a single type id. */
export function localizedTypeName(typeId) {
  if (!typeId) return "";
  return game.i18n.localize(`FRONTS.DangerType.${typeId}.name`);
}

export function localizedTypeImpulse(typeId) {
  if (!typeId) return "";
  return game.i18n.localize(`FRONTS.DangerType.${typeId}.impulse`);
}

export function localizedCategoryLabel(categoryId) {
  if (!categoryId) return "";
  return game.i18n.localize(`FRONTS.DangerCategory.${categoryId}.label`);
}

/** GM moves for a category, localized and padded/truncated to MOVES_PER_DANGER slots. */
export function localizedMoves(categoryId) {
  const category = categoryById(categoryId);
  const count = category?.moveCount ?? 0;
  const moves = Array.from({ length: count }, (_, i) =>
    game.i18n.localize(`FRONTS.DangerMoves.${categoryId}.${i}`)
  );
  return Array.from({ length: MOVES_PER_DANGER }, (_, i) => moves[i] ?? "");
}

export function localizedDooms() {
  return IMPENDING_DOOMS.map((id) => ({
    id,
    name: game.i18n.localize(`FRONTS.Doom.${id}.name`),
    description: game.i18n.localize(`FRONTS.Doom.${id}.description`)
  }));
}

export function localizedDoomName(doomId) {
  if (!doomId || doomId === "custom") return "";
  return game.i18n.localize(`FRONTS.Doom.${doomId}.name`);
}

export function localizedThemes() {
  return THEMES.map((theme) => ({
    ...theme,
    label: game.i18n.localize(`FRONTS.Theme.${theme.id}`)
  }));
}

export function makePortents(count = 3) {
  return Array.from({ length: count }, () => ({ text: "", done: false }));
}

export function makeDanger() {
  return {
    name: "",
    type: "",
    typeCategory: "",
    impulse: "",
    moves: Array.from({ length: MOVES_PER_DANGER }, () => ""),
    flipped: false,
    impendingDoom: "",
    customDoom: "",
    portents: makePortents()
  };
}

export function makeCastMember() {
  return { name: "", description: "", uuid: "", docType: "", img: "" };
}

export function defaultState() {
  return {
    journalId: null,
    theme: DEFAULT_THEME,
    name: "",
    category: "campaign",
    parentFrontId: "",
    description: "",
    cast: [makeCastMember()],
    stakes: [""],
    dangers: Array.from({ length: 2 }, () => makeDanger())
  };
}
