# Build 1.1.1 — the quick door leaves the phone

The online sheet is built in the `v1.1.0 オンラインロビー` JS block. Build 27 gave
it a third door beside JOIN BY CODE: QUICK MATCH, which walked six room codes and
either joined a waiting room or opened one on a 60 s clock.

For 1.1.1 that door is **hidden on the phone**. Nothing under it is removed:

- the core block (`v1.1.0 オンライン中核`) still carries `OnlineCommand = 'quick'`,
  the six doors, the room it opens and its clock, and every test that walks them
  still runs;
- the button and its hint keep their markup, ids and pointer handler, so the
  door can come back by flipping one constant.

## The switch

At the top of the lobby block:

```js
const ICE_WOLF_ONLINE_QUICK_VISIBLE = false;
```

and where the button's label is refreshed each frame:

```js
show(nodes.quick, ICE_WOLF_ONLINE_QUICK_VISIBLE);
show(nodes.quickHint, ICE_WOLF_ONLINE_QUICK_VISIBLE);
```

`show()` is the sheet's own helper; it toggles the `iwo-hide` class
(`display:none!important`). The idle state therefore shows:

- the room-code field and JOIN BY CODE,
- CREATE ROOM (with its 🔒 PRO badge for a free player),
- the rule chips and the stage chips.

No layout, copy or rule changes; `npm test` stays green with the strings the
older lobby tests look for (`data-online-quick`, `command('quick')`).

## The version it ships as

This branch is also the 1.1.1 train, so the version now lives everywhere the
verifier looks: `MARKETING_VERSION = 1.1.1` and `CURRENT_PROJECT_VERSION = 45` in
both pbxproj configurations, `DEFAULT_MARKETING_VERSION` / `DEFAULT_BUILD_NUMBER`
in `scripts/ios/verify-ios-project.py`, and `1.1.1` in `game.json`'s
`properties.version` and `package.json`. The in-game marker (menu footer and the
`BuildText` object) reads `ICE WOLF v1.1.1`.
