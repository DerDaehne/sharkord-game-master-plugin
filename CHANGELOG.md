# Changelog

What each version changes for the people who use the plugin. The numbers follow
[Semantic Versioning](https://semver.org); the rule for this project is in
[CONTRIBUTING.md](CONTRIBUTING.md#versions).

## 0.2.0 (2026-12-23)

- "Take back" beside the result in the character sheet undoes your last roll there: check, push,
  attack, damage, death roll or rest. What it changed on the character goes back; a value
  changed since stays, and the sheet names it. The message stays in the channel, crossed out
  and marked "Taken back". Rolls by `/roll` and `/check` cannot be taken back.
- A push taken back leaves the failed check, to push again with another condition.
- The conditions offered for a push stand in three columns, so all six fit on a phone.

## 0.1.1 (2026-12-23)

- The open character sheet no longer covers the chat: from a window of 1024 px on, the
  channel, an open thread or voice chat and Sharkord's settings make room beside it.
- "Rest" clicked right before or after "−1" no longer undoes the healing or the step without
  a word. If a value has changed in the meantime, the sheet says that nothing was saved.
- A player who may not roll reads that in the language of the sheet, with whom to ask.
- Opening the sheet by hotkey while typing leaves the focus in the text field.

## 0.1.0 (2026-12-22)

The first numbered version; every build before it called itself 0.0.1. It needs
Sharkord v0.0.35. Characters saved by an earlier build are kept.

- The "Dragonbane" page with characters and their sheets, a card for every skill,
  ability, weapon, armor and item, and suggestions while typing a name.
- The character sheet beside the voice controls with the tabs "Skills", "Fight",
  "Gear" and "Notes", rests, death rolls, and the bane from an active condition.
- `/roll`, `/check` and `/combat`, secret rolls, and the "GM" page with the party.
- Name, hit points, willpower and conditions on the voice cards.
- English and German.
