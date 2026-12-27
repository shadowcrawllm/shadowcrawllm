# Contributing

Thanks for helping. A few rules keep the tool private and predictable:

- **No silent contact.** Everyone a feature contacts is listed in docs/privacy.md, and `"polite": true` turns it off. Routes over
  operators nobody can vouch for are off by default. Nothing may leave before the VPN check.
- **Tests stay offline.** `npm test` runs without network; live checks belong in `bench/`.
- **Verbatim means verbatim.** Answers quote page text; never paraphrase inside a quote.
- Keep changes small, add a test, and describe user-visible changes in the pull request.

Run the tests with `npm test` and the benchmark with the scripts in `bench/` (see bench/README.md).
By contributing you agree that your contribution is licensed under the Apache License 2.0.
