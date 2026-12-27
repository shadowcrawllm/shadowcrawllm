# Examples

Replace `/home/you` with your home directory (MCP clients need an absolute path). `shadowcrawllm doctor` prints the
path of the command.

## Claude Code

```sh
claude mcp add shadowcrawllm -- ~/.local/bin/shadowcrawllm mcp
```

## Claude Desktop

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "shadowcrawllm": { "command": "/home/you/.local/bin/shadowcrawllm", "args": ["mcp"] }
  }
}
```

## Cursor

`~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "shadowcrawllm": { "command": "/home/you/.local/bin/shadowcrawllm", "args": ["mcp"] }
  }
}
```

## VS Code (GitHub Copilot agent mode)

`.vscode/mcp.json`:

```json
{
  "servers": {
    "shadowcrawllm": { "type": "stdio", "command": "/home/you/.local/bin/shadowcrawllm", "args": ["mcp"] }
  }
}
```

## Codex CLI

`~/.codex/config.toml`:

```toml
[mcp_servers.shadowcrawllm]
command = "/home/you/.local/bin/shadowcrawllm"
args = ["mcp"]
```

## Docker as the MCP server

With the VPN container from `compose.yaml` running (`docker compose up -d vpn`):

```json
{
  "mcpServers": {
    "shadowcrawllm": {
      "command": "docker",
      "args": ["compose", "-f", "/home/you/shadowcrawllm/compose.yaml", "run", "--rm", "-T", "shadowcrawllm", "mcp"]
    }
  }
}
```

More: [cli.md](cli.md) (command line), [docker.md](docker.md) (container and VPN), [config.json](config.json)
(a config with every top-level key).

## Any MCP client, by hand

The server speaks newline-delimited JSON-RPC 2.0 on stdio (MCP protocol versions 2024-11-05 to 2025-11-25):

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"demo","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"read_page","arguments":{"url":"https://www.rfc-editor.org/rfc/rfc2324","question":"What does error 418 mean?"}}}' \
| shadowcrawllm mcp
```
