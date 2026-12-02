# Releasing

UML GUI is published to **Open VSX** (used by VSCodium, Gitpod, Theia and others).
Publisher / namespace: `mertorian` · extension ID: `mertorian.uml-gui`.

## One-time setup

1. Create an Eclipse Foundation account at https://accounts.eclipse.org.
2. Log in at https://open-vsx.org with GitHub. Under *Settings*, link the Eclipse account and sign the
   **Publisher Agreement**.
3. In *Settings → Access Tokens*, create a token. Keep it private: put it in your shell or CI secrets,
   never in the repo.
4. Create the namespace (once):
   ```bash
   npx ovsx create-namespace mertorian -p "$OVSX_PAT"
   ```
5. Optional but recommended: request namespace verification by opening a namespace-claim issue at
   https://github.com/EclipseFdn/open-vsx.org.

## Each release

1. Bump `version` in `vscode/package.json` and add an entry to `vscode/CHANGELOG.md`.
2. Test and package:
   ```bash
   npm test
   ```
   ```bash
   cd vscode && npm run package
   ```
3. Install the `.vsix` locally and try it:
   ```bash
   codium --install-extension vscode/uml-gui-<version>.vsix
   ```
4. Publish:
   ```bash
   npx ovsx publish vscode/uml-gui-<version>.vsix -p "$OVSX_PAT"
   ```
5. Tag the release in git (`v<version>`) and push the tag.

Microsoft's Marketplace (for regular VS Code users) takes the same `.vsix` via `vsce publish`, using a
Marketplace publisher named `mertorian` and an Azure DevOps token.
