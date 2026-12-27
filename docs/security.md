# How this was checked

ShadowCrawLLM was audited three times before its first release. The code was written with Claude, an AI model; each audit was
done by a separate Claude session that had not written it, with probes that measure instead of trusting the documentation.
That is not an audit by an independent security firm; if you find something, please [report it](../SECURITY.md). What was
found and fixed, in short:

| Found | Now |
|---|---|
| The browser started without its sandbox when the system blocked it | Pages are rendered only inside the sandbox, `doctor` names the command that allows it |
| The VPN was checked once per call; a mobile modem or DSL dial-up counted as a tunnel; name lookups were not checked | Checked before every connection, for every address and the nameservers; only known VPN interfaces count |
| A small packed DOCX file crashed the server; crafted pages kept it busy for seconds to minutes | Size and memory limits; search patterns run in linear time; the load test runs with every change |
| Helper programs could use the network and read the user's files, keys in the environment and the machine id | No socket, only the file they work on, a short list of environment variables, no memory image after a crash |
| Page text reached the model unmarked, and a page could imitate the marker | Envelope with a random id; imitated markers are removed |
| Several MCP clients gave the model only the structured details, not the page | Text only by default |
| Headers from `accessFile` followed a redirect to another host in rendered pages | Every redirect is checked separately when such headers are set |
| The answer details contained a path with the account name | No local paths |
| The shipped browser was months old | A pinned stable version, dated; `doctor` warns 60 days after its release |

## Check it yourself

- `shadowcrawllm selftest` plays websites to the installed engine: requests without a tunnel, after a tunnel drop, page text on
  disk, the envelope, the helper sandbox. It sends nothing.
- `shadowcrawllm doctor` shows what is active on your machine.
- `npm test` runs the offline tests, among them the VPN rules and pages built to waste time (`core/standalone/test/`).
- `sh docker/try.sh <image>` builds a WireGuard tunnel between containers, reads through it, removes it and expects a refusal.

## Known limits

- The check covers where your system sends traffic, not what the VPN provider does with it, and not a local resolver's own
  questions ([privacy](privacy.md#the-vpn-check)).
- Your MCP client and your model see and may keep every answer ([privacy](privacy.md#what-your-client-and-your-model-see)).
- Instructions hidden in pages are recognized in English and German only, and paraphrased ones not at all
  ([privacy](privacy.md#prompt-injection)).
- Without Landlock (Linux before 5.13) the helpers have no network, but can read your files.
- Requests and rendered pages name different Chrome versions ([privacy](privacy.md#how-it-treats-websites)).
