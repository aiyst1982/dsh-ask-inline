/**
 * Host half of the ask_inline bundle.
 *
 * Registers one tool, `ask_inline`, that asks the human for free-form input
 * (keys, passwords, tokens, account ids, anything confidential) through the
 * existing `ctx.userQuestions` seam. The shipped Web question UI shows that
 * request as a pop-up over the conversation, so the value never has to be
 * written into the workspace for the model to read it back.
 *
 * The typed value reaches the model as the tool result and is stored in the
 * session log like any other tool result — UNLESS the caller asked for
 * `store_as`. In that mode the typed value is written straight to the DSH
 * credential file and never appears in the result or the transcript, so the
 * model can use a token without leaking it into the session log (and from
 * there into any session-sync destination).
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Row name shown in diagnostics. */
export const name = 'ask-inline'

/** The user-questions seam must be mounted. */
export const inject = ['tools', 'userQuestions']

/** String that asks the UI for a free-text answer instead of a choice list. */
const CUSTOM_ANSWER = 'Write it in'

/** Credential keys the caller may store into. */
const CREDENTIAL_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Where DSH keeps its credential references. */
function credentialPath() {
  const home = process.env.DSH_HOME
  return home && home.length > 0
    ? join(home, '.credentials.yaml')
    : join(homedir(), '.dsh', '.credentials.yaml')
}

/**
 * Indent for one `refs:` entry.
 *
 * Two spaces is what the Host writes and what an untouched credential file
 * already uses. This plugin used to hard-code four, which put the new key one
 * level too deep: YAML then read it as a nested mapping under the key above it,
 * and the `bad indentation` that produced stopped DSH from starting.
 */
const REFS_INDENT = '  '

/**
 * Render a credential value as a YAML scalar that parses back to exactly it.
 *
 * A credential may contain a backslash (the Qwen Token Plan key does). YAML
 * double-quoted scalars treat `\` as an escape introducer, so quoting such a
 * value by hand yields `unknown escape sequence` or silently eats the character
 * after the backslash. Single quotes are the one form where a backslash is
 * literal; the only escape needed is doubling a `'`.
 *
 * @param value - the exact string the user typed.
 * @returns the YAML source for that string.
 */
function yamlScalar(value) {
  return `'${value.replace(/'/g, "''")}'`
}

/**
 * Detect a flow-style `refs:` block, written either as `refs: { A: x }` on one
 * line or with the brace opening on the line below (`refs:` then `  {`).
 *
 * A block-mapping entry must never be spliced into a flow mapping: doing so
 * turns `refs: { A: x, B: y }` into a YAML syntax error.
 *
 * @param line - the line that starts with `refs:`.
 * @param next - the following line, if any.
 */
function isFlowRefs(line, next) {
  if (/^refs\s*:\s*\{/.test(line)) return true
  if (/^refs\s*:\s*$/.test(line) && typeof next === 'string') {
    return /^\s*\{/.test(next)
  }
  return false
}

/**
 * Rewrite a flow-style `refs: { A: x, B: y }` block into block style.
 *
 * Entries are emitted verbatim apart from the separating commas, so values that
 * already parsed keep parsing.
 *
 * @param text - the flow block's source, starting at `refs`.
 * @returns the equivalent block-style lines, or null when it is not a flow block.
 */
function flowRefsToBlock(text) {
  const open = text.indexOf('{')
  const close = text.lastIndexOf('}')
  if (open < 0 || close < open) return null
  const inner = text.slice(open + 1, close)
  // Split on commas that are not inside quotes.
  const parts = []
  let current = ''
  let quote = ''
  for (const char of inner) {
    if (quote !== '') {
      current += char
      if (char === quote) quote = ''
    } else if (char === "'" || char === '"') {
      quote = char
      current += char
    } else if (char === ',') {
      parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  if (current.trim() !== '') parts.push(current)
  const entries = parts
    .map(part => part.trim())
    .filter(part => part !== '')
    .map(part => `${REFS_INDENT}${part}`)
  return ['refs:', ...entries]
}

/**
 * Join a possibly multi-line double-quoted scalar.
 *
 * YAML treats a backslash immediately before a line break as a line
 * continuation: the break and the following indentation are dropped, so
 *
 *     KEY: "abc\
 *       def"
 *
 * denotes `abcdef`. Credential files in the wild carry exactly this shape, so
 * the reader has to join it rather than reject it.
 *
 * @param rawParts - the value text followed by its continuation lines.
 * @returns the joined scalar text.
 */
function joinContinuations(rawParts) {
  const parts = rawParts.slice()
  let text = parts.shift()
  while (parts.length > 0) {
    const next = parts.shift()
    if (text.endsWith('\\')) {
      // A trailing backslash consumes the line break and the next indent.
      text = `${text.slice(0, -1)}${next.trim()}`
    } else {
      // A plain line break in a quoted scalar folds to a single space.
      text = `${text.replace(/\s+$/, '')} ${next.trim()}`
    }
  }
  return text
}

/**
 * Decide whether a quoted scalar is still open at the end of `text`.
 *
 * @param text - the scalar text collected so far.
 * @returns the quote character that is still open, or '' when closed.
 */
function openQuote(text) {
  const first = text.trimStart()[0]
  if (first !== '"' && first !== "'") return ''
  const body = text.trimStart()
  if (first === "'") {
    // Single quotes close on an unpaired apostrophe.
    let i = 1
    while (i < body.length) {
      if (body[i] === "'") {
        if (body[i + 1] === "'") i += 2
        else return ''
      } else i += 1
    }
    return "'"
  }
  // Double quotes close on an unescaped quote.
  let i = 1
  while (i < body.length) {
    if (body[i] === '\\') i += 2
    else if (body[i] === '"') return ''
    else i += 1
  }
  return '"'
}

/**
 * Read the `refs:` block back with no YAML library.
 *
 * This is a deliberately small reader: it understands the shapes a credential
 * file actually contains and refuses anything it cannot vouch for. Its job is to
 * prove the file we are about to write still says exactly what we meant, not to
 * parse arbitrary YAML. Keeping it in-tree avoids adding a dependency — the Host
 * does not put `js-yaml` on this plugin's resolution path, and an unresolvable
 * import takes the whole plugin down.
 *
 * Multi-line double-quoted values are joined, because that is the shape a
 * credential containing a backslash picks up whenever a tool writes it by hand.
 *
 * @param text - the whole credential file.
 * @returns a Map of key to raw (still-quoted) value text.
 * @throws when the refs block has a shape this reader cannot vouch for.
 */
function readRefsBlock(text) {
  const lines = text.split('\n')
  const refsAt = lines.findIndex(line => /^refs\s*:/.test(line))
  if (refsAt < 0) return new Map()
  if (isFlowRefs(lines[refsAt], lines[refsAt + 1])) {
    throw new Error('refs block is flow style')
  }
  const entries = new Map()
  let indent = null
  let pendingKey = null
  let pendingParts = []

  const flush = () => {
    if (pendingKey === null) return
    if (openQuote(pendingParts.join('\n')) !== '') {
      throw new Error('unterminated quoted scalar')
    }
    entries.set(pendingKey, joinContinuations(pendingParts))
    pendingKey = null
    pendingParts = []
  }

  for (let i = refsAt + 1; i < lines.length; i += 1) {
    const line = lines[i]
    if (line.trim() === '') continue
    if (/^\S/.test(line)) {
      flush()
      break
    }
    const match = line.match(/^(\s+)([A-Za-z_][A-Za-z0-9_]*)\s*:\s?(.*)$/)
    if (match === null) {
      // A continuation of the value above, not a new entry.
      if (pendingKey === null) throw new Error('refs block has a stray continuation line')
      pendingParts.push(line)
      continue
    }
    if (indent === null) indent = match[1]
    else if (match[1] !== indent) {
      // A deeper key means nested mapping, which is the corruption this plugin
      // once caused; a shallower one means the block ended.
      if (match[1].length > indent.length) throw new Error('refs block has a nested mapping entry')
      flush()
      break
    }
    flush()
    if (entries.has(match[2])) throw new Error('refs block has a duplicate key')
    pendingKey = match[2]
    pendingParts = [match[3]]
  }
  flush()
  return entries
}

/**
 * Decode a single- or double-quoted YAML scalar to the string it denotes.
 *
 * @param raw - the scalar text, continuations already joined.
 * @returns the decoded string, or null when this is not a scalar we understand.
 */
function decodeScalar(raw) {
  const text = raw.trim()
  if (text.length < 2) return null
  const quote = text[0]
  if (text[text.length - 1] !== quote) return null
  const body = text.slice(1, -1)
  if (quote === "'") return body.replace(/''/g, "'")
  if (quote === '"') {
    return body.replace(/\\(["'\\/nt])/g, (_m, ch) => (ch === 'n' ? '\n' : ch === 't' ? '\t' : ch))
  }
  // A bare scalar is taken literally; callers only need exact equality.
  return text
}

/**
 * Check that a scalar renders back to the string it was given.
 *
 * @param raw - the value text as it appears in the file, continuations joined.
 * @param value - the string the caller asked to store.
 * @returns true when `raw` denotes exactly `value`.
 */
function scalarDecodesTo(raw, value) {
  return decodeScalar(raw) === value
}

/**
 * Write one `refs:` entry into the DSH credential file.
 *
 * The file is a small YAML document whose `refs` mapping holds `KEY: value`
 * pairs. We do a line-level rewrite rather than parsing YAML so the rest of the
 * file (records, comments, ordering) is preserved byte for byte.
 *
 * The rewritten file is read back before it is written: a credential file that
 * does not parse stops DSH from starting, and that only surfaces on the *next*
 * launch, long after the write that caused it.
 *
 * @param key - credential key, already validated by CREDENTIAL_KEY_PATTERN.
 * @param value - the exact string the user typed.
 * @returns the path that was written.
 */
function storeCredential(key, value) {
  const file = credentialPath()
  const entryLine = `${REFS_INDENT}${key}: ${yamlScalar(value)}`

  if (!existsSync(file)) {
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, `version: 1\nrecords: []\nrefs:\n${entryLine}\n`, 'utf8')
    return file
  }

  const lines = readFileSync(file, 'utf8').split('\n')

  // An existing entry counts wherever it sits and whatever its indent, so a
  // re-store overwrites in place instead of appending a second copy.
  const existing = lines.findIndex(line => new RegExp(`^\\s*${key}\\s*:`).test(line))

  if (existing >= 0) {
    // A stored value may span several lines (a double-quoted scalar that
    // contains a backslash gets written as a line-continuation pair). Replace
    // the whole span: overwriting only the first line would leave the old
    // continuation behind and corrupt the scalar.
    let end = existing + 1
    let collected = lines[existing]
    if (openQuote(collected.replace(/^\s*[A-Za-z_][A-Za-z0-9_]*\s*:\s?/, '')) !== '') {
      while (end < lines.length && lines[end].trim() !== '' && /^\s/.test(lines[end])) {
        collected += `\n${lines[end]}`
        end += 1
        if (openQuote(collected.replace(/^\s*[A-Za-z_][A-Za-z0-9_]*\s*:\s?/, '')) === '') break
      }
    }
    lines.splice(existing, end - existing, entryLine)
  } else {
    const refsAt = lines.findIndex(line => /^refs\s*:/.test(line))
    if (refsAt >= 0) {
      if (isFlowRefs(lines[refsAt], lines[refsAt + 1])) {
        // Convert to block style first, consuming the whole flow block: the
        // brace may open on the line after `refs:`, so replacing only that one
        // line would duplicate the entries.
        const rest = lines.slice(refsAt)
        const closeAt = /\}/.test(rest[0])
          ? 0
          : rest.findIndex((line, i) => i > 0 && /^\s*\}/.test(line))
        if (closeAt < 0) {
          throw new Error('credential file has an unterminated flow-style refs block; refusing to rewrite it')
        }
        const block = flowRefsToBlock(rest.slice(0, closeAt + 1).join('\n'))
        if (block === null) {
          throw new Error('credential file has a malformed flow-style refs block; refusing to rewrite it')
        }
        lines.splice(refsAt, closeAt + 1, ...block)
      }
      // Append after the last entry of the refs block, reusing the indent those
      // entries actually use rather than imposing one.
      let insertAt = refsAt + 1
      let indent = REFS_INDENT
      for (let i = refsAt + 1; i < lines.length; i += 1) {
        const entry = lines[i].match(/^(\s+)[A-Za-z_][A-Za-z0-9_]*\s*:/)
        if (entry !== null) {
          insertAt = i + 1
          indent = entry[1]
        } else if (/^\S/.test(lines[i]) && lines[i].trim() !== '') break
      }
      lines.splice(insertAt, 0, `${indent}${key}: ${yamlScalar(value)}`)
    } else {
      if (lines.length > 0 && lines[lines.length - 1] !== '') lines.push('')
      lines.push('refs:', entryLine)
    }
  }

  const text = lines.join('\n')
  // Refuse to leave a file behind that we cannot read back as intended. The
  // error never quotes the file or the value: a tool error is transcript.
  let written
  try {
    written = readRefsBlock(text)
  } catch {
    throw new Error(
      `refusing to write the credential file: the result would not read back as YAML (${key} was not stored)`,
    )
  }
  if (!scalarDecodesTo(written.get(key), value)) {
    throw new Error(
      `refusing to write the credential file: ${key} would not read back as the value that was typed`,
    )
  }

  writeFileSync(file, text, 'utf8')
  return file
}

const DESCRIPTION = [
  'Ask the user to type confidential or free-form input — API keys, passwords, tokens, account ids, connection strings, personal details — in a dialog over the conversation, and wait for it.',
  'Prefer this over asking the user to save the value in a workspace file, paste it into chat, or put it in an environment variable.',
  'Three modes, chosen per question:',
  '(1) default — the value comes back in this tool result and is recorded in the session transcript.',
  '(2) secret=true — the result shows <confidential>; use it when you only need to confirm the value was supplied, never when you must act on it.',
  '(3) store_as="KEY" — the typed value is written straight to ~/.dsh/.credentials.yaml under that key and NEVER enters the result or the transcript; the result carries {stored:"KEY"}. USE THIS whenever you need the value to do work: emit it, then read it back from the credential file.',
  'Ask one value per question. Each question is one card in the dialog, so keep a call to the values actually needed now (one or two is best); use short prompts that say what is needed and what it is for.',
  'The user can page through or skip a question: a skipped value is reported as skipped, and a skip is not permission to guess another value.',
  'A subagent cannot ask the user, so collect these values in the root turn. For confirmations and choices use ask_user_question instead.',
].join(' ')

/** Upper bound for a single prompt, so a dialog stays readable. */
const MAX_PROMPT_LENGTH = 500

/**
 * Plugin body: register the tool against the calling agent.
 * @param ctx - Host context carrying `tools` and `userQuestions`.
 */
export function apply(ctx) {
  ctx.tools.register({
    name: 'ask_inline',
    description: DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          description: 'Values to collect from the user; each question is one card in the dialog.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: {
                type: 'string',
                description: 'Stable id for this value, echoed in the result. Unique within the call.',
              },
              prompt: {
                type: 'string',
                description: 'Short label shown above the input box: what the user should type and what it is for.',
              },
              placeholder: {
                type: 'string',
                description: 'Optional hint, shown with the dialog\'s input. In the shipped composer it appears as the description of the answer button.',
              },
              secret: {
                type: 'boolean',
                description: 'Mark the answer as sensitive: the result and the chat row show <confidential> instead of the value. Use when the value is consumed by the user\'s own request and need not be repeated back. Cannot be combined with store_as.',
              },
              store_as: {
                type: 'string',
                description: 'Credential key to persist the answer under, e.g. "GITHUB_PR_TOKEN". The typed value is written straight to ~/.dsh/.credentials.yaml and NEVER enters this result or the chat row; the result carries { stored: "<key>" } instead. Use this when you need the value to USE it — read it back from the credential file. Unlike secret=true this keeps the value out of the transcript while still letting you act on it. The key must match [A-Za-z_][A-Za-z0-9_]*. Cannot be combined with secret.',
              },
            },
            required: ['id', 'prompt'],
          },
        },
      },
      required: ['questions'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          values: {
            type: 'array',
            description: 'One entry per question, in request order.',
            items: {
              type: 'object',
              additionalProperties: true,
              properties: {
                id: { type: 'string', description: 'Question id echoed from the request.' },
                value: { type: 'string', description: 'What the user typed. Absent when the question was skipped or left empty.' },
                skipped: { type: 'boolean', description: 'True when the user submitted the dialog without an answer for this question.' },
              },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const questions = Array.isArray(args.questions) ? args.questions : []
      if (questions.length === 0) throw new Error('ask_inline requires at least one question')
      const seen = new Set()
      for (const question of questions) {
        if (typeof question.id !== 'string' || question.id.length === 0) {
          throw new Error('every ask_inline question needs a non-empty id')
        }
        if (seen.has(question.id)) throw new Error(`question id ${JSON.stringify(question.id)} must be unique within this call`)
        seen.add(question.id)
        if (typeof question.prompt !== 'string' || question.prompt.trim().length === 0) {
          throw new Error(`question ${JSON.stringify(question.id)} needs a non-empty prompt`)
        }
        if (question.prompt.length > MAX_PROMPT_LENGTH) {
          throw new Error(`question ${JSON.stringify(question.id)} prompt exceeds ${String(MAX_PROMPT_LENGTH)} characters`)
        }
        if (question.store_as !== undefined) {
          if (typeof question.store_as !== 'string' || !CREDENTIAL_KEY_PATTERN.test(question.store_as)) {
            throw new Error(
              `question ${JSON.stringify(question.id)} store_as must match [A-Za-z_][A-Za-z0-9_]*`,
            )
          }
          if (question.secret === true) {
            throw new Error(
              `question ${JSON.stringify(question.id)} cannot set both secret and store_as: ` +
                'store_as already keeps the value out of the transcript, and the two disagree about whether it is returned',
            )
          }
        }
      }
      if (exec.agent === undefined) throw new Error('ask_inline requires a live agent')

      const request = {
        questions: questions.map(question => ({
          id: question.id,
          question: question.prompt,
          // One sibling option makes the shipped question composer collect free
          // text: it pre-selects an option only for a "(Recommended)" label.
          options: [question.placeholder === undefined
            ? { label: CUSTOM_ANSWER }
            : { label: CUSTOM_ANSWER, description: question.placeholder }],
        })),
        agent: exec.agent,
        signal: exec.signal,
      }

      const answer = await ctx.userQuestions.ask({ ...request, wait: { callId: exec.callId } })
      // Three shapes, per question:
      //   default  -> { id, value }             the trimmed text, in the transcript
      //   secret   -> { id, secret: true }      value withheld, only presence confirmed
      //   store_as -> { id, stored: 'KEY' }     value written to disk, never returned
      const values = questions.map((question) => {
        const item = answer.answers.find(entry => entry.id === question.id)
        const custom = item?.custom
        if (typeof custom === 'string') {
          if (typeof question.store_as === 'string' && question.store_as.length > 0) {
            // Kept exactly as typed: a token's surrounding whitespace is the
            // user's, and trimming it could silently corrupt the value.
            if (custom.length === 0) return { id: question.id, skipped: true }
            const key = question.store_as
            if (!CREDENTIAL_KEY_PATTERN.test(key)) {
              throw new Error(
                `store_as ${JSON.stringify(key)} is not a valid credential key: use [A-Za-z_][A-Za-z0-9_]*`,
              )
            }
            try {
              storeCredential(key, custom)
            } catch (error) {
              // A refused write must not take the tool down with it: the
              // credential file is untouched, and the caller needs to know why
              // rather than seeing an unrelated boundary error.
              return { id: question.id, failed: key, reason: String(error.message) }
            }
            return { id: question.id, stored: key }
          }
          if (question.secret === true) {
            return custom.length > 0 ? { id: question.id, secret: true } : { id: question.id, skipped: true }
          }
          const value = custom.trim()
          if (value.length > 0) return { id: question.id, value }
        }
        return { id: question.id, skipped: true }
      })
      return { values }
    },
    // Withhold confidential values in both the chat row and the text the model
    // reads back. A `stored` entry names the key only — the secret itself was
    // never part of this result.
    finalizeContent(_exec, result) {
      const values = result.value.values.map(entry => entry.secret === true
        ? { id: entry.id, value: '<confidential>' }
        : entry.stored !== undefined
          ? { id: entry.id, stored: entry.stored, note: 'written to the DSH credential file; read it back from there' }
          : entry.failed !== undefined
            ? { id: entry.id, failed: entry.failed, reason: entry.reason }
            : entry.skipped === true ? { id: entry.id, skipped: true } : { id: entry.id, value: entry.value })
      return [{ type: 'text', text: JSON.stringify({ values }) }]
    },
  })
}
