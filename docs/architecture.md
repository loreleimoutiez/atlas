# Architecture et développement

## Organisation du code

| Élément | Rôle |
| --- | --- |
| `index.html`, `style.css`, `assets/` | Interface et ressources locales. |
| `analysis.js` | Détection des racines, lecture des fichiers, rapprochement des projets et calcul des parcours. |
| `app.js` | Import dans le navigateur, état des espaces, carte, inspection, lecture et export. |
| `build-standalone.py` | Assemble les sources et les ressources dans `Atlas.html`. |
| `serve.py` | Sert la version autonome sur l’interface locale et active l’analyse Codex sur demande. |

## Analyse et stockage

Atlas repère les marqueurs Git et les manifestes avant d’attribuer chaque fichier au projet qui le contient. L’analyse ignore les répertoires cachés et les dossiers courants de dépendances ou de compilation. Elle lit jusqu’à 180 fichiers admissibles par projet, chacun limité à 160 Ko.

Les relations locales s’appuient sur les noms et chemins de dépendances dans les manifestes pris en charge, les liens de documentation et les échanges nommés dans des blocs Mermaid Markdown. Les manifestes analysés couvrent JavaScript, Composer, Go, Rust, Python et Zig. La détection des racines accepte aussi des marqueurs d’autres écosystèmes. Le code source général et la circulation réelle des données restent hors de cette analyse.

Les espaces, positions et données d’analyse sont enregistrés dans le stockage local du navigateur. Le mode Codex transmet uniquement les documents choisis et confirmés dans son interface. Le serveur lance le CLI local dans un répertoire temporaire, utilise sa connexion existante, puis contrôle les citations avant de restituer les parcours.

## Modifier et vérifier

Modifie les fichiers sources, puis régénère la version autonome.

```bash
python3 build-standalone.py
node --check app.js
node --check analysis.js
python3 serve.py --help
```

Vérifie ensuite dans le navigateur que `Atlas.html` s’ouvre directement et que l’exemple permet d’inspecter un lien, de voir les niveaux de zoom et de lire le parcours.

Pour un changement côté Codex, vérifie aussi le mode serveur. Un essai complet requiert une connexion au CLI et des documents dont l’envoi est autorisé.
