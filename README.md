<img width="2172" height="724" alt="atlas" src="https://github.com/user-attachments/assets/fdcb7c52-ed47-4c15-942c-98d9455ef43a" />


# Atlas

Atlas is a local explorer for software ecosystems. Drop a folder or a collection of repositories to explore projects, dependencies, and exchanges described in their documentation.

## Get started

```bash
git clone https://github.com/loreleimoutiez/atlas.git
cd atlas
```

Open `Atlas.html` in Firefox, Chromium, or Chrome. This standalone file includes the app and its assets. Local analysis requires no server or dependency installation.

Choose **Open an example** on a blank map to try the graph and an animated journey, or drop your own folders onto the canvas.

## Features

- **Project discovery** — Atlas detects Git roots and manifests inside a parent folder. It keeps internal packages grouped with their parent projects.
- **Knowledge map** — Browse projects, technologies, and concepts, with source references and excerpts. Move cards individually, lock the layout, or zoom in to explore.
- **Source-backed relationships** — Select a link to see its direction, type, and supporting files.
- **Animated journeys** — Follow exchanges described in supported Mermaid diagrams or explore a path between projects.
- **Workspaces** — Keep separate maps, clear the active workspace, or export its data as JSON or SVG.

## Optional Codex analysis

Codex can suggest journeys and classify concepts from selected source, configuration, and documentation files. This mode requires Python 3 and a signed-in Codex CLI.

```bash
python3 serve.py --codex
```

Open [Atlas on port 18766](http://127.0.0.1:18766/), choose **Analyze with Codex**, select documents, and confirm sending them. Atlas checks that the returned quotes appear in the selected documents before showing suggestions. The optional local ZPM reader displays a copied memory’s schema, results, and available proof trees. See the [user guide](docs/usage.md).

## Documentation

- [User guide](docs/usage.md) — Import an ecosystem, follow a journey, and manage your maps.
- [Architecture and development](docs/architecture.md) — Local analysis, storage, limitations, and the standalone build.
- [Contributing](CONTRIBUTING.md) — Contribution and verification guidelines.
- [Publishing the preview](docs/publishing.md) — Build the landing page and deploy it to GitHub Pages.

Atlas is an independent app. Its graph takes inspiration from Calmement, and its interface uses the AWF palette. See the [Geist font license](assets/Geist-LICENSE.txt).
