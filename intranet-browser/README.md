# Intranet Edge Browser — Windows x64 offline candidate

Requires an IT-approved Microsoft Edge installation. Includes Node 24.23.0 and Playwright MCP 0.0.85 with its pinned dependencies/licenses; no Edge installer, npm downloads, browser extension, token, credential, profile, or background listener. Default starts visible, fresh isolated Edge with browser sandbox enabled, using stdio (Playwright's browser connection uses a local pipe, not a listening CDP port). Isolation does not grant access or restrict which origins the MCP user requests; enable only for approved tasks and sites. It does not inherit signed-in tabs. Do not export browser state or collect cookies, local storage, tokens, or credentials. If blocked by policy, stop and contact IT.

## Verify and use

1. Obtain ZIP SHA-256 separately from the approved release record, verify the ZIP and unpack to an approved versioned folder. Verify the bundled node.exe signature/publisher as required by IT. No PATH changes or local installation are needed for Node.
2. Optional local check in PowerShell, in the extracted folder: `./node/node.exe ./smoke.mjs`. This opens isolated Edge against an inline synthetic data page, calls the MCP tools and closes it. It does not touch a real site or DSH.
3. DSH Desktop 0.2.2-rc.5 ships the MCP manager. Its configured server map has a key such as intranet-edge and settings transport stdio, command (absolute path to bundled node.exe), and args (one absolute path to start.mjs). No env, token, shell, npm, or cwd required. See dsh-mcp.example.json for the settings map shape (not a standalone DSH configuration file). Do not wrap a map in mcpServers unless the specific UI explicitly requires it. Do not overwrite existing servers. There is no confirmed dedicated MCP form in this build; the tested contract is the published manager configuration, not an observed registration through GUI.
4. If GUI registration is unavailable, only with owner approval have the DSH operator merge the following entry into the actual Desktop profile patch, preserving other manager servers. This kit never edits the profile. The patch replaces the full servers map, not just a new server entry. Restart if needed; start a fresh session, verify mcp__intranet-edge__browser_navigate and browser_snapshot are visible, and validate on the local fixture before testing an approved site. To roll back, disable/remove only this server (or revert the backed-up operator change).

~~~yaml
- id: mcp-manager
  config:
    servers:
      intranet-edge:
        transport: stdio
        command: 'C:/Approved Kits/Intranet Browser/node/node.exe'
        args: ['C:/Approved Kits/Intranet Browser/start.mjs']
~~~

## Optional, separate consent mode

For approved existing-tab use only: [Microsoft's extension](https://github.com/microsoft/playwright/tree/main/packages/extension#readme) installed through the approved Edge extension catalog; register a separate stdio entry pointing to the same bundled node.exe with args absolute vendor/node_modules/@playwright/mcp/cli.js, --browser, msedge, --extension. Use Microsoft's per-connection browser approval dialog and explicitly choose approved tabs. Leave PLAYWRIGHT_MCP_EXTENSION_TOKEN unset; do not include it in a shared artifact. This bypasses the fixed isolated launcher intentionally, is not the default, and has not been tested by this kit. Do not start the upstream legacy background scripts, change policies, or open any debugging listener.

## Provenance and remaining acceptance

See sources.json; the two ZIPs were checked against GitHub Release digest and official Node published SHASUMS256. The ds_tmp legacy background launcher, HTTP config and extension/token scripts are excluded. [Microsoft Playwright MCP](https://github.com/microsoft/playwright-mcp) documents flags; [DSH manager 0.2.2-rc.5](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/packages/mcp/mcp-manager/README.md) and [Desktop/Web bundle](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/packages/bundle/web-app/cordis.patch.yml) specify the native configuration. Target Desktop registration, enterprise Edge/SSO and blocked-network acceptance are still required. Offline packaging is not offline intranet access, and does not imply that Edge itself never makes background requests.
