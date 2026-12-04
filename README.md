# Atlas

Atlas est un explorateur local d’écosystèmes logiciels. Dépose un dossier ou un ensemble de dépôts pour explorer les projets, leurs dépendances et les échanges décrits dans leur documentation.

## Démarrer

```bash
git clone https://github.com/loreleimoutiez/atlas.git
cd atlas
```

Ouvre `Atlas.html` dans Firefox, Chromium ou Chrome. Le fichier contient l’application et ses ressources. L’analyse locale fonctionne sans serveur et sans installation de dépendances.

Sélectionne **Ouvrir un exemple** sur une carte vide pour essayer le graphe et un parcours animé. Tu peux aussi déposer directement un dossier sur le canvas.

## Fonctionnalités

- **Import de projets** — Atlas repère les racines Git et les manifestes dans un dossier parent. Les packages internes restent rattachés à leur projet.
- **Carte interactive** — Déplace les projets, isole leur voisinage et zoome pour révéler les composants, les dépendances et les sources.
- **Relations sourcées** — Clique sur un lien pour consulter son sens, son type et les fichiers qui le justifient.
- **Parcours animés** — Suis les échanges décrits dans les diagrammes Mermaid pris en charge ou explore un chemin entre deux projets.
- **Espaces de travail** — Crée des cartes indépendantes, vide l’espace actif et exporte ses données en JSON.

## Analyse facultative avec Codex

Le mode Codex permet de proposer des parcours à partir de documents en texte libre. Il requiert Python 3 et un CLI Codex authentifié.

```bash
python3 serve.py --codex
```

Ouvre [Atlas sur le port 18766](http://127.0.0.1:18766/), clique sur **Analyser avec Codex**, sélectionne les documents et confirme leur envoi. Atlas vérifie les citations renvoyées dans les documents sélectionnés avant d’afficher les propositions.

## Documentation

- [Guide d’utilisation](docs/utilisation.md) — Importer un écosystème, lire un parcours et gérer les cartes.
- [Architecture et développement](docs/architecture.md) — Analyse locale, stockage, limites et génération de la version autonome.
- [Contribuer](CONTRIBUTING.md) — Vérifications et consignes de contribution.

Atlas est une application indépendante. Le graphe s’inspire de Calmement et l’interface reprend la palette AWF. Voir la [licence de la police Geist](assets/Geist-LICENSE.txt).
