# Using Atlas

## Import a folder

Open `Atlas.html` and drop one or more folders onto the canvas. **Add a folder** opens the browser's folder picker. Drop a parent folder to import the projects Atlas detects within it.

Atlas uses Git repositories and manifests as markers. It generally keeps nested packages with their parent project. If Atlas finds no marker, it displays the dropped folder as one project card. Drop a folder again to reanalyze it.

## Explore the map

- Drag the canvas to pan and drag a project to move it. Use the mouse wheel or the bottom-left controls to zoom.
- **Arrange by connections** groups linked projects. **Isolate neighbors** highlights direct links to the selected project.
- Search by project, component, dependency, description, or source file. Select a result or press Enter to center on the first match.
- Zoom in to reveal satellite cards. Select a project, satellite, or link to open its details. **Center and explore** opens the detailed view for a project.

| Relationship | Meaning |
| --- | --- |
| Declared dependency | A manifest declares a dependency or path to another detected project. |
| Documentation hint | A document references another project. |
| Documented flow | A diagram describes a directed transfer and names the data or message involved. |

## Follow a journey

Open **Journeys** and select a detected exchange or **Between two projects**. Playback follows the sender and recipient on the map. The side panel shows the payload, explanation, and source when available. Atlas uses temporary map cards for journey participants that have no matching project or component. Use the playback controls or select a step to navigate.

Diagrams and dependencies describe architecture or configuration. Atlas does not capture live traffic. A project can have map connections without a detailed journey when its documentation contains no supported diagram.

## Analyze with Codex

Run `python3 serve.py --codex` from the Atlas directory. If needed, sign in with `codex login`. Keep the terminal open and go to [the local Atlas app](http://127.0.0.1:18766/).

**Analyze with Codex** accepts up to twelve Markdown, Mermaid, or text documents, with a combined size of 150 KB or less. Atlas lists the selected files before sending them. Suggestions cite excerpts from those documents and are added to the workspace where the analysis started.

## Manage workspaces

**New workspace** opens a blank map. Use the workspace picker to return to another map. **Clear this workspace** removes its graph and journeys after confirmation. Your original folders stay on disk.

Saved data depends on the browser and the address used. The standalone file and the local server address have separate storage. If the browser cannot connect, open the standalone file or restart the server from your terminal.

**Export** saves a JSON file with the active map, relationships, sources, and journeys. Atlas does not yet support importing this file.
