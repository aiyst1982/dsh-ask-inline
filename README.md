# dsh-ask-inline

English | [中文](README.zh-CN.md)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin that lets an agent ask for confidential input — API keys, passwords, tokens, account ids, connection strings — in a pop-up dialog over the conversation instead of asking you to save the value into a workspace file.

## What it does

- **Pop-up dialog** — the agent calls `ask_inline`, and the question panel opens over the composer exactly like the built-in `ask_user_question`. The typed value comes back as the tool result.
- **`store_as`** — ask the user to type a credential and write it straight to `~/.dsh/.credentials.yaml` under a key you name. The value never enters the transcript or the chat row; the result only carries `{ "stored": "KEY" }`.
- **`secret`** — return the answer but show `<confidential>` in the transcript and in what the model reads back.
- **Skips are explicit** — an unanswered or empty field comes back as `skipped: true`, never a guessed value.

## Requirements

- DeepSeek Harness 0.3.0-rc.2 or a later 0.3.x (the tool parameters use the 0.3 JSON Schema form).
- No npm dependencies: the plugin is plain ESM with Node built-ins only.

## Install

From npm:

```sh
dsh plugin --profile desktop add @aiyst1982/dsh-ask-inline
```

From GitHub:

```sh
dsh plugin --profile desktop add github:aiyst1982/dsh-ask-inline
```

From a local checkout (linked):

```sh
dsh plugin --profile desktop add "@aiyst1982/dsh-ask-inline@link:/absolute/path/to/dsh-ask-inline"
```

The bundle registers the tool at the host scope, so `ask_inline` is offered in every session and every agent preset. Restart DeepSeek Harness (or open a new session) after installing.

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

## Licence

MIT
