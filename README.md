# SOCode official plugins

The plugins the SOCode team makes for [SOCode](https://socode.dev)'s plugin store, and the store's
catalog.

| Path | What it is |
| --- | --- |
| `plugins/<id>/` | One plugin: its manifest, `store.json`, README, CHANGELOG and sources. |
| `catalog/roots/` | The signed chain of root files, `1.json` first. Never edit or remove one. |
| `catalog/featured.json`, `catalog/killlist.json` | The unsigned sources of the collections and of the list of stopped plugins. |
| `catalog/verified-publishers.json` | GitHub logins with the Verified badge. |

The formats and rules are in
[SOCode's plugin docs](https://github.com/socodehq/socode/blob/master/docs/native/plugins/marketplace.md).

## Changing a plugin

1. Change it, raise `version` in `socode-plugin.json` and add a `## <version>` section to
   `CHANGELOG.md`. A change to `store.json` alone needs no new version.
2. Open a pull request. CI builds every plugin from source and runs the store's checks.
3. Merging to `main` builds, signs and uploads the catalog. SOCode sees it within six hours.

Check locally with the tool from the SOCode repository:

```sh
cargo run --manifest-path ../socode/crates/socode-gpui/Cargo.toml -p socode-catalog -- \
  lint plugins --shelf official
```

## Collections

The first collection in `catalog/featured.json` is the store's large covers. The others, in their
order, are the sections of the "Made by SOCode" shelf in SOCode and on socode.dev. A new plugin
goes into one of them; what none names is listed under "More", and a theme joins `themes`.

## Stopping a plugin

Add it to `catalog/killlist.json` and merge; every SOCode that is running stops it within an hour.
No `contentHashes` stops every version.

```json
{ "entries": [{ "key": "socode.example", "contentHashes": [], "reason": "Shown to users.", "at": "2027-01-01T00:00:00Z" }] }
```

## Keys

- **Root keys** are made and kept offline by their holders. They sign `catalog/roots/<n>.json`,
  which names the catalog key, and never go to CI.
- **The catalog key** is the `SOCODE_CATALOG_KEY` secret of the `publish` environment. It expires
  after 90 days: a root holder signs the next root file, naming a new catalog key, before then. The
  build fails a week ahead.
