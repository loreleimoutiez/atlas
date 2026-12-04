# Using Atlas

## Import a folder

Open `Atlas.html` and drop one or more folders onto the canvas. **Add a folder** opens the browser's folder picker. Drop a parent folder to import the projects Atlas detects within it.

Atlas uses Git repositories and manifests as markers. It generally keeps nested packages with their parent project. If Atlas finds no marker, it displays the dropped folder as one project card. Drop a folder again to reanalyze it.

## Explore the map

- Drag the canvas to pan. Project cards, satellite cards, and temporary journey participants can be moved individually. **Lock positions** protects the layout. Atlas remembers the layout, zoom, and selection per workspace.
- Use the wheel, pinch gesture, or zoom buttons to zoom. **Full screen** expands the explorer on supported browsers.
- **Arrange by connections** groups linked projects. **Isolate neighbors** highlights direct links to the selected project.
- Search by project, component, dependency, description, or source file. Select a result or press Enter to center on the first match.
- Open a project’s **Technologies**, then select a technology to inspect its concepts. All indexed cards share one layout. Selecting a card highlights it and opens its details while the surrounding cards stay in place. Concept cards show source references and excerpts when available. Atlas uses file types and declarations, supported configuration, and documentation headings to populate this hierarchy.
- Zoom in to reveal technologies and components, then their concepts, then sources and dependencies. Card captions become visible gradually as you zoom, and their size is capped on screen. Atlas leaves space between visible detail cards by prioritizing nearby branches and suppressing overlapping cards. Pan or search to reach additional concepts. Full SVG export includes the complete index. Select a project, satellite, or link to open its details. **Center and explore** opens the detailed view for a project.

| Relationship | Meaning |
| --- | --- |
| Declared dependency | A manifest declares a dependency or path to another detected project. |
| Documentation hint | A document references another project. |
| Documented flow | A diagram describes a directed transfer and names the data or message involved. |

## Follow a journey

Open **Journeys** and select a detected exchange or **Between two projects**. Playback follows the sender and recipient on the map. The side panel shows the payload, explanation, and source when available. Atlas uses temporary map cards for journey participants that have no matching project or component. Use the project filter, playback speed, and step controls to navigate. Learning paths use the available concept explanations and excerpts.

Diagrams and dependencies describe architecture or configuration. Atlas does not capture live traffic. A project can have map connections without a detailed journey when its documentation contains no supported diagram.

## Analyze with Codex

Run `python3 serve.py --codex` from the Atlas directory. If needed, sign in with `codex login`. Keep the terminal open and go to [the local Atlas app](http://127.0.0.1:18766/).

Open **Analyze with Codex**, select a project, then choose up to twelve source, configuration, or documentation files with a combined size of 150 KB or less. Atlas lists the files before requesting permission to send them. Suggestions cite excerpts from those files. Verified concept citations appear on the selected project’s cards, while suggested journeys appear in the workspace where the analysis started.

## Read a local ZPM memory

Launch Atlas with a trusted local project already using ZPM. Repeat the flag to add more projects.

```bash
python3 serve.py --zpm-project ../tower
```

Open [the local Atlas app](http://127.0.0.1:18766/), then select **ZPM memory**, a project, and a memory segment. Use **Read schema** to discover fact predicates and **Run read query** to view the bindings and proof tree when available. Atlas runs ZPM against a temporary copy of persisted source and journal files. Use this feature with trusted local ZPM stores. It does not query an existing daemon or write to the source project.

## Manage workspaces

**New workspace** opens a blank map. Use the workspace picker to return to another map. **Clear this workspace** removes its graph and journeys after confirmation. Your original folders stay on disk.

Saved data depends on the browser and the address used. The standalone file and the local server address have separate storage. If the browser cannot connect, open the standalone file or restart the server from your terminal.

**Export → Workspace JSON** saves the active map, relationships, sources, and journeys. Atlas does not yet support importing this file. **Full map SVG** exports the map and indexed knowledge cards as a standalone vector image. **Visible map SVG** keeps the current zoom and crop.
