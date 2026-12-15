# @local/dsh-ask-inline-preset

Preset wiring for [`ask_inline`](../ask-inline). This bundle restates the shipped
DSH 0.3.0-rc.2 agent presets in full and adds one row to each:

| Preset | Row inserted after |
| --- | --- |
| `standard` | `tool-ask-user` |
| `ptc` | `tool-ask-user` |
| `minimal` | `tool-fs` |
| `cordis` | `tool-ask-user` |
| `chat` | `tool-web` |

A preset override replaces the whole `config`, so every shipped preset is copied
verbatim and only the `ask-inline-tool` row is added:

```yaml
- id: ask-inline-tool
  name: '@local/dsh-ask-inline'
```

## Requirements

- DeepSeek Harness 0.3.0-rc.2.
- `@local/dsh-ask-inline` installed in the profile as a dependency (it supplies
  the tool the preset rows reference).

## Install

```sh
dsh plugin --profile desktop add "@local/dsh-ask-inline@link:<path>/ask-inline"
dsh plugin --profile desktop add "@local/dsh-ask-inline-preset@link:<path>/ask-inline-preset"
```

## Upgrading DSH

`cordis.patch.yml` is tied to the shipped presets of DSH 0.3.0-rc.2. On a DSH
upgrade, re-copy `presets/<name>.patch.yml` from `@deepseek-ai/dsh-web-app` and
re-add the `ask-inline-tool` row; the comments in `cordis.patch.yml` say the
same.

## Configuration

None.
