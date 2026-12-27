# Settings

This folder holds the settings of Gofurs del Sol Staking Fun, as JSON files:

- `defaults/` holds the settings that ship with the app, one file for each
  concern. Never edit one: an update of the app replaces them.
- `overrides/` holds one machine's changes to them, in a checkout of the
  source ([overrides/README.md](overrides/README.md)). Git ignores them.

The app works with the shipped settings as they are.
[docs/configuration.md](../docs/configuration.md) says how to change one, what
happens when a file is wrong, and what every setting means.
