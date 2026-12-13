Use the [repository map and commands](../README.md) and the [working conventions](../AGENTS.md).

The live client is in `web/` and the API starts at `server/index.js`. Follow the boundaries in `web/eslint.config.js`, and keep changes to `/api/v2` compatible with `web/core/api/contract.ts`. Verify reader behavior through web journeys and API behavior through the server contract. The previous client at `/old` lives in `legacy/`.
