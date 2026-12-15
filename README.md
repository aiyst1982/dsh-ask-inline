# dsh-ask-inline

English | [中文](README.zh-CN.md)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin that lets an agent ask for confidential input — API keys, passwords, tokens, account ids, connection strings — in a pop-up dialog over the conversation, instead of asking you to save the value into a workspace file.

This repository holds two local bundles that work together:

| Directory | Package | Role |
| --- | --- | --- |
| [`ask-inline/`](ask-inline) | `@local/dsh-ask-inline` | The tool bundle. Registers the `ask_inline` tool on the shipped question-dialog seam. |
| [`ask-inline-preset/`](ask-inline-preset) | `@local/dsh-ask-inline-preset` | Preset wiring. Adds an `ask-inline-tool` row to the shipped agent presets (`standard`, `ptc`, `minimal`, `cordis`, `chat`). |

## What it does

- **Pop-up dialog** — the agent calls `ask_inline`, and the question panel opens over the composer exactly like the built-in `ask_user_question`. The typed value comes back as the tool result.
- **`store_as`** — ask the user to type a credential and write it straight to `~/.dsh/.credentials.yaml` under a key you name. The value never enters the transcript or the chat row; the result only carries `{ "stored": "KEY" }`.
- **`secret`** — return the answer but show `<confidential>` in the transcript and in what the model reads back.
- **Skips are explicit** — an unanswered or empty field comes back as `skipped: true`, never a guessed value.

## Requirements

- DeepSeek Harness 0.3.0-rc.2 (the tool schema is the 0.3 JSON Schema form; verified on 0.3.0-rc.2).
- No npm dependencies: the plugin is plain ESM with Node built-ins only.

## Install

Local bundles are installed by linking their directories into your profile. Clone the repository, then from its root:

```sh
# POSIX shell
dsh plugin --profile desktop add "@local/dsh-ask-inline@link:$(pwd)/ask-inline"
dsh plugin --profile desktop add "@local/dsh-ask-inline-preset@link:$(pwd)/ask-inline-preset"
```

```powershell
# PowerShell — forward slashes work in the link: spec
$repo = (Get-Location).Path -replace '\\','/'
dsh plugin --profile desktop add "@local/dsh-ask-inline@link:$repo/ask-inline"
dsh plugin --profile desktop add "@local/dsh-ask-inline-preset@link:$repo/ask-inline-preset"
```

If `dsh` is not on PATH, run it as `pnpm dsh plugin ...` or through the app's own runtime.

Then check the profile's `package.json`:

- `@local/dsh-ask-inline` must be in `dependencies` and **not** in `dsh.profile.bundles` — the tool is loaded by the preset rows, not as a host bundle. Remove it from `bundles` if `plugin add` put it there.
- `@local/dsh-ask-inline-preset` must be in both `dependencies` and `dsh.profile.bundles`.

Restart DeepSeek Harness and start a new session; `ask_inline` should be offered in the tool list.

## Usage

One call carries one or more questions; each question is one card in the dialog.

```json
{
  "questions": [
    { "id": "api_key", "prompt": "DeepSeek API key", "placeholder": "sk-...", "store_as": "DEEPSEEK_API_KEY" }
  ]
}
```

| parameter | meaning |
| --- | --- |
| `id` | stable id echoed in the result; unique within the call |
| `prompt` | short label above the input box |
| `placeholder` | optional hint for the input |
| `secret` | mark the answer sensitive: transcript and model-facing result show `<confidential>`; cannot be combined with `store_as` |
| `store_as` | credential key matching `[A-Za-z_][A-Za-z0-9_]*`; the value is written to `~/.dsh/.credentials.yaml` and never returned; cannot be combined with `secret` |

Result:

```json
{ "values": [ { "id": "api_key", "stored": "DEEPSEEK_API_KEY" } ] }
```

## Limitations

- `store_as` rewrites the `refs:` block of `~/.dsh/.credentials.yaml`; the plugin refuses the write when the result would not read back as the value typed.
- The shipped dialog shows what you type as you type it; `secret` keeps the value out of the transcript, it does not mask the input box.
- A subagent cannot ask the user — `userQuestions` rejects delegated callers; collect values in the root turn.

## DSH upgrades

[`ask-inline-preset/cordis.patch.yml`](ask-inline-preset/cordis.patch.yml) restates the shipped presets from DSH 0.3.0-rc.2 in full, because a preset override replaces the whole `config`. After a DSH upgrade, re-copy the shipped preset files from `@deepseek-ai/dsh-web-app/presets/` and re-add the `ask-inline-tool` row, following the comments in that file.

## Licence

MIT
