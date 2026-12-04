# Publishing the Atlas preview

## Preview locally

```bash
python3 build-preview.py
```

Open `preview-dist/index.html` in a browser. **Try Atlas** opens the static app and **Download Atlas.html** saves a copy that runs without a server. The build includes the interface, sample screenshot, icon, font, and font license. It does not include the local Codex server.

## Deploy to GitHub Pages

In the repository settings, open **Pages** and select **GitHub Actions** as the publishing source. Then open **Actions**, select **Deploy Atlas preview**, and run it from `main`. The deployment job reports the published URL. The workflow runs on demand, so a push alone does not publish the site.

Changing the repository visibility is a separate choice. Review the files and commit metadata that will become visible, and decide which license, if any, to apply to the Atlas source. The bundled Geist font has its own license.

For information about availability on different GitHub plans, see the [GitHub Pages workflow guide](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
