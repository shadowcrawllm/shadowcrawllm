# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub: open the repository's **Security** tab and choose
**Report a vulnerability** (private vulnerability reporting). Do not open a public issue for them.

Helpful in a report: the version (`shadowcrawllm --version`), your config without secrets, the steps to reproduce and
what you expected. We aim to acknowledge reports within a week.

## In scope

- Requests that leave without a VPN tunnel while `egress` is `strict`, `route` or `tailscale`
- Anything written to disk in memory-only mode beyond what docs/privacy.md lists
- Pages rendered without the browser sandbox while `engine.browserSandbox` is `required`
- Pages or documents that crash the server, silence it, keep one call busy for more than 30 seconds or exhaust memory
- Ways for a web page to reach private or local addresses (SSRF), escape the
  helpers' network and file sandbox or run code
- Ways for page text to leave its envelope or to reach the model without it (new wording that the phrase markers miss is a
  known limit, but reports with examples are welcome)
- Secrets from `accessFile` showing up in answers, details or logs

## Out of scope

- What your VPN provider does with your traffic
- Sites that detect or block the tool
- Behaviour with `egress: "off"` or `browserSandbox: "off"` that the documentation describes
