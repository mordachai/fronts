[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/W7W01A1ZN1)

![Foundry v14](https://img.shields.io/badge/foundry-v14-blue?style=for-the-badge)  ![Github All Releases](https://img.shields.io/github/downloads/mordachai/fronts/total.svg?style=for-the-badge) ![GitHub Release](https://img.shields.io/github/v/release/mordachai/fronts?display_name=tag&style=for-the-badge&label=Current%20version)
# Journal Fronts

Create **Adventure Fronts** and **Campaign Fronts** right inside Foundry Journal Entries. The idea comes from Dungeon World, but the module itself is **system-agnostic** — it doesn't touch any system's rules, so you can bring the concept of Fronts into any game to keep your world moving with its own agenda, even when the players aren't looking.

<img width="950"  alt="image" src="https://github.com/user-attachments/assets/d0549614-8e69-47bf-826d-535f7320b981" />

### What you get

- **Two Front types.** Campaign Fronts hold the big picture; Adventure Fronts can link to a Campaign Front, and each Campaign Front automatically keeps a live list of its linked Adventures.
- **Danger cards.** Each Danger has a name, a type and impulse (pick from built-in Dungeon World categories or write your own), a set of GM moves, Grim Portents you can check off as they happen, and an Impending Doom. Cards flip to show their moves at the table.
- **Cast tied to your world.** Drag an Actor or a Scene straight onto a cast slot to link it — its portrait/token art comes along for the ride.
- **It's a real Journal Entry.** Every Front gets an Overview page (a readable narrative summary you can also hand-edit) and a Moves page for GM reference — so it's there in your Journal directory like anything else, shareable, exportable, backed up with your world.
- **Import what you already have.** Bring Fronts in from a JSON export, a simple Markdown convention, or straight from the classic fillable Dungeon World Fronts worksheet PDF.
- **Five visual themes** — fantasy, cyberpunk, modern, old west, classic — pick one per Front, right from the sheet.

<img width="950" alt="image" src="https://github.com/user-attachments/assets/6dd0fd32-cec3-4f93-82b1-a19e0200709e" />

---

### Requirements

- Foundry VTT v14. No dependent game system — works with anything.

---

### Installation

Use this manifest in Foundry (Add-on Modules → Install Module):

```text
https://github.com/mordachai/fronts/releases/latest/download/module.json
```

### Using it

- In the Journal Directory, use the **Fronts** button to start a new Front, or **Import Front** to bring in JSON/Markdown/PDF files.
- Right-click any Journal Entry that's a Front for **View Front** / **Edit Front**, or use the pencil icon in its own sheet header.

---

### API

Other modules/macros can drive Fronts through `game.journalFronts`:

```js
game.journalFronts.open();               // open the editor for a new, blank Front
game.journalFronts.edit(journalId);      // open the editor for an existing Front
game.journalFronts.view(journalId);      // open the read-only view for a Front
game.journalFronts.import(files);        // import Fronts from a FileList/File[] (.json, .md, .pdf)
```

`journalId` is the id of the `JournalEntry` backing the Front. `import()` returns a Promise resolving to `{ imported, skipped }`.
