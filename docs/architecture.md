# Architecture and development

## Code layout

| File | Role |
| --- | --- |
| `index.html`, `style.css`, `assets/` | Interface and local assets. |
| `analysis.js` | Project root detection, file analysis, relationship matching, and path finding. |
| `app.js` | Browser imports, workspace state, the map, detail views, playback, and export. |
| `build-standalone.py` | Bundles sources and assets into `Atlas.html`. |
| `serve.py` | Serves the standalone build on the loopback interface and optionally enables Codex analysis. |

## Analysis and storage

Atlas finds Git markers and manifests before assigning each file to its owning project. It skips hidden directories and common dependency or build directories. It examines up to 180 eligible manifests and documents plus 65 recognized source or configuration files per project, with a limit of 160 KB per file.

Local relationships come from dependency names and paths in supported manifests, links in documentation, and labeled exchanges in Markdown Mermaid blocks. Manifest analysis supports JavaScript, Composer, Go, Rust, Python, and Zig. Project root detection also recognizes markers from other ecosystems. The knowledge map reads source declarations, file types, Markdown headings, and selected configuration formats. Semantic call-graph analysis and live traffic tracing are outside the current scope.

Atlas saves workspaces, positions, and analysis results in browser storage. Codex mode sends the documents you select and confirm. The server calls the local CLI from a temporary directory, uses its existing sign-in, and validates quotes before returning journey and concept suggestions. The optional ZPM bridge only reads local projects configured at server startup. It copies their supported files, discovers fact predicates through the CLI schema, and runs read queries on the copy.

## Build and verify

Edit the source files, then regenerate the standalone build.

```bash
python3 build-standalone.py
node --check app.js
node --check analysis.js
python3 serve.py --help
```

Open `Atlas.html` directly in a browser. Use the sample map to inspect a relationship, check the zoom levels, and play a journey.

For changes to Codex analysis, also verify server mode. An end-to-end run requires a signed-in CLI and documents you are authorized to send.
