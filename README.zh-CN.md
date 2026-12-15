# dsh-ask-inline

[English](README.md) | 中文

一个 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件：让 agent 在对话上方的弹窗里询问敏感信息——API 密钥、密码、令牌、账号 id、连接串等，不必让你把值先写进工作区文件。

## 做什么

- **弹窗输入** — agent 调用 `ask_inline`，问题面板在输入框上方弹出，和内置的 `ask_user_question` 一样。用户输入的内容作为工具结果返回给 agent。
- **`store_as`** — 让用户输入凭据后直接写进 `~/.dsh/.credentials.yaml` 的指定 key，值不会出现在会话记录和聊天行里；结果只有 `{ "stored": "KEY" }`。
- **`secret`** — 保留返回值，但在会话记录和模型读到的结果里显示 `<confidential>`。
- **跳过是明确的** — 没填或空的字段返回 `skipped: true`，不会拿猜测的值顶上。

## 要求

- DeepSeek Harness 0.3.0-rc.2 或更新的 0.3.x（工具参数使用 0.3 的 JSON Schema 形式）。
- 无 npm 依赖：插件是纯 ESM，只用 Node 内置模块。

## 安装

从 npm：

```sh
dsh plugin --profile desktop add @aiyst1982/dsh-ask-inline
```

从 GitHub：

```sh
dsh plugin --profile desktop add github:aiyst1982/dsh-ask-inline
```

从本地克隆（link）：

```sh
dsh plugin --profile desktop add "@aiyst1982/dsh-ask-inline@link:/absolute/path/to/dsh-ask-inline"
```

bundle 把工具注册在宿主作用域，所以每个会话、每个 agent 预设都能看到 `ask_inline`。安装后重启 DeepSeek Harness（或新开一个会话）。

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

## 许可证

MIT
