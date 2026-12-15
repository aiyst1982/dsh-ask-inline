# dsh-ask-inline

[English](README.md) | 中文

一个 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件：让 agent 在对话上方的弹窗里询问敏感信息——API 密钥、密码、令牌、账号 id、连接串等，不必让你把值先写进工作区文件。

仓库里有两个配合使用的本地 bundle：

| 目录 | 包名 | 作用 |
| --- | --- | --- |
| [`ask-inline/`](ask-inline) | `@local/dsh-ask-inline` | 工具包。在 DSH 现有的提问弹窗 seam 上注册 `ask_inline` 工具。 |
| [`ask-inline-preset/`](ask-inline-preset) | `@local/dsh-ask-inline-preset` | 预设接线。给随 DSH 发布的 agent 预设（`standard`、`ptc`、`minimal`、`cordis`、`chat`）加上 `ask-inline-tool` 一行。 |

## 做什么

- **弹窗输入** — agent 调用 `ask_inline`，问题面板在输入框上方弹出，和内置的 `ask_user_question` 一样。用户输入的内容作为工具结果返回给 agent。
- **`store_as`** — 让用户输入凭据后直接写进 `~/.dsh/.credentials.yaml` 的指定 key，值不会出现在会话记录和聊天行里；结果只有 `{ "stored": "KEY" }`。
- **`secret`** — 保留返回值，但在会话记录和模型读到的结果里显示 `<confidential>`。
- **跳过是明确的** — 没填或空的字段返回 `skipped: true`，不会拿猜测的值顶上。

## 要求

- DeepSeek Harness 0.3.0-rc.2（工具 schema 使用 0.3 的 JSON Schema 形式，已在 0.3.0-rc.2 验证）。
- 无 npm 依赖：插件是纯 ESM，只用 Node 内置模块。

## 安装

本地 bundle 通过把目录链接进 profile 来安装。克隆仓库后，在仓库根目录执行：

```sh
# POSIX shell
dsh plugin --profile desktop add "@local/dsh-ask-inline@link:$(pwd)/ask-inline"
dsh plugin --profile desktop add "@local/dsh-ask-inline-preset@link:$(pwd)/ask-inline-preset"
```

```powershell
# PowerShell —— link: 里面用正斜杠
$repo = (Get-Location).Path -replace '\\','/'
dsh plugin --profile desktop add "@local/dsh-ask-inline@link:$repo/ask-inline"
dsh plugin --profile desktop add "@local/dsh-ask-inline-preset@link:$repo/ask-inline-preset"
```

如果 PATH 里没有 `dsh`，用 `pnpm dsh plugin ...` 或改用应用自带的运行时执行。

然后检查 profile 的 `package.json`：

- `@local/dsh-ask-inline` 要在 `dependencies` 里，但**不要**在 `dsh.profile.bundles` 里——工具是给预设行引用的，不是宿主 bundle。如果 `plugin add` 把它写进了 `bundles`，删掉那一项。
- `@local/dsh-ask-inline-preset` 要同时在 `dependencies` 和 `dsh.profile.bundles` 里。

重启 DeepSeek Harness 并新开一个会话，工具列表里应该就能看到 `ask_inline`。

## 用法

一次调用可带一个或多个问题，每个问题在弹窗里是一张卡片。

```json
{
  "questions": [
    { "id": "api_key", "prompt": "DeepSeek API key", "placeholder": "sk-...", "store_as": "DEEPSEEK_API_KEY" }
  ]
}
```

| 参数 | 含义 |
| --- | --- |
| `id` | 结果里回显的稳定 id；同一次调用内唯一 |
| `prompt` | 输入框上方的短标签 |
| `placeholder` | 可选提示 |
| `secret` | 标记答案敏感：会话记录和模型看到的结果显示 `<confidential>`；不能和 `store_as` 同用 |
| `store_as` | 匹配 `[A-Za-z_][A-Za-z0-9_]*` 的凭据 key；值写进 `~/.dsh/.credentials.yaml`，不返回；不能和 `secret` 同用 |

结果：

```json
{ "values": [ { "id": "api_key", "stored": "DEEPSEEK_API_KEY" } ] }
```

## 局限

- `store_as` 会改写 `~/.dsh/.credentials.yaml` 的 `refs:` 块；如果写完后无法回读为同一个值，插件会拒绝写入。
- 自带弹窗在输入时会明文显示；`secret` 只是把值挡在会话记录之外，不会遮住输入框。
- 子 agent 不能向用户提问——`userQuestions` 会拒绝被委派的调用方；请在根会话里收集。

## DSH 升级

[`ask-inline-preset/cordis.patch.yml`](ask-inline-preset/cordis.patch.yml) 完整重述了 DSH 0.3.0-rc.2 的随版本发布的预设（预设覆盖会替换整个 `config`）。DSH 升级后，需要从 `@deepseek-ai/dsh-web-app/presets/` 重新复制预设文件并重新加上 `ask-inline-tool` 一行，文件开头的注释里有说明。

## 许可证

MIT
