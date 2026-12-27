# Overrides

This folder holds one machine's changes to the settings of Gofurs del Sol
Staking Fun, in a checkout of the source or in the download of a release. An
override is a JSON file with the name of a file in `config/defaults/`, such as
`server.json`. It holds only the keys that change, and every other key keeps its
shipped value.

Nothing here is committed. `.gitignore` leaves out every file in this folder
but this document, since an override may hold an rpc endpoint's URL with an api
key in it.

For example, a file of this name and content has the app listen on port 5050:

```text
config/overrides/server.json
{ "port": 5050 }
```

The app reads this folder as it starts, unless it was started with
`--overrides <folder>`, which names another folder in its place. A copy of the
app installed from npm keeps its overrides in such a folder, because an update
replaces the installed package whole. Its icon on the desktop names no folder,
so start it by its command to have them read.

The merge rules, what the app does when a file is wrong, and every setting with the values it takes are in [docs/configuration.md](../../docs/configuration.md).
