# @local/dsh-ask-inline

Adds one agent tool, `ask_inline`, that collects confidential or free-form values
through a pop-up dialog instead of a workspace file. This is the tool half of the
pair in this repository; [`../ask-inline-preset`](../ask-inline-preset) wires it
into the shipped agent presets.

## What it does

The agent calls `ask_inline` with one or more questions. The shipped Web question
composer opens over the conversation, the user types the value, and the value
comes back as the tool result. Nothing is written to the workspace by the tool.

## Tool shape

```json
{
  "questions": [
    { "id": "api_key", "prompt": "DeepSeek API key", "placeholder": "sk-...", "store_as": "DEEPSEEK_API_KEY" }
  ]
}
```

- `id` — echoed in the result; unique within the call.
- `prompt` — label above the input box. Keep it short and say what the value is for.
- `placeholder` — optional hint, shown as the description of the dialog's one button.
- `secret` — mark the answer as sensitive: the transcript and the model-facing
  result show `<confidential>` instead of the value. Cannot be combined with
  `store_as`.
- `store_as` — a credential key matching `[A-Za-z_][A-Za-z0-9_]*`. The typed value
  is written straight to `~/.dsh/.credentials.yaml` and never enters the result or
  the transcript; the result carries `{ "stored": "<key>" }`. Cannot be combined
  with `secret`.

Result:

```json
{ "values": [ { "id": "api_key", "stored": "DEEPSEEK_API_KEY" } ] }
```

Each entry is one of `{ id, value }`, `{ id, secret: true }`,
`{ id, stored: "KEY" }`, `{ id, failed: "KEY", reason }`, or
`{ id, skipped: true }`.

## Open the tool to an agent

A bundle supplies a Host tool; an agent preset decides which tools its agents
see. Add a row to the preset you use (for example in the Agent Preset editor):

```yaml
- id: ask-inline-tool
  name: '@local/dsh-ask-inline'
```

Presets other than the one you edit are unaffected. The companion
[`@local/dsh-ask-inline-preset`](../ask-inline-preset) does this for the shipped
presets.

## Where the dialog appears

It uses the existing `ctx.userQuestions` seam, so it renders through
`@deepseek-ai/dsh-client-ui-user-questions` exactly like a model-issued
`ask_user_question`: the question panel opens over the composer in the current
session. Each question is one card, so a call with several questions becomes a
few steps with Next/Previous.

## Limitations

- The value reaches you as tool output, so the call is stored in the session log
  like any other tool call. This plugin keeps it out of the workspace, not out of
  the transcript. Use `store_as` when the value must not appear in the transcript.
- The shipped dialog shows what you type as you type it; `secret` does not mask
  the input box. For a `secret` answer, both the chat row and what the model
  reads back show `<confidential>`; keep the value in mind instead of in the
  transcript.
- A subagent cannot call it: `userQuestions` rejects delegated callers.

## Requirements

- DeepSeek Harness 0.3.0-rc.2 (the tool parameters are a plain JSON Schema, as
  the 0.3 tool registry expects).

## Configuration

None.
