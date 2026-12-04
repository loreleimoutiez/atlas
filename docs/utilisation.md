# Utiliser Atlas

## Importer un dossier

Ouvre `Atlas.html`, puis dépose un ou plusieurs dossiers sur le canvas. **Ajouter un dossier** ouvre le sélecteur du navigateur. Déposer un dossier parent permet d’importer les projets qu’Atlas détecte dans son arborescence.

Atlas utilise les dépôts Git et les manifestes comme marqueurs. Un package imbriqué dans un projet reste généralement rattaché à celui-ci. Si aucun marqueur n’est détecté, le dossier déposé devient une seule carte. Redéposer le dossier relance son analyse.

## Explorer la carte

- Glisse le fond pour naviguer et un projet pour le repositionner. La molette et les commandes en bas à gauche modifient le zoom.
- **Organiser par liens** regroupe les projets connectés. **Isoler le voisinage** met en avant les liens directs du projet sélectionné.
- Le zoom révèle progressivement les cartes satellites. Clique sur un projet, un satellite ou un lien pour lire ses détails. **Centrer et explorer** ouvre directement la vue détaillée d’un projet.

| Relation | Signification |
| --- | --- |
| Déclaration | Un manifeste déclare une dépendance ou un chemin vers un autre projet détecté. |
| Indice documentaire | Un document contient une référence à un autre projet. |
| Flux documenté | Un diagramme décrit un transfert orienté avec une donnée ou un message nommé. |

## Suivre un parcours

Ouvre **Parcours** et sélectionne un échange détecté ou **Entre deux projets**. La lecture montre l’émetteur, le destinataire et la donnée indiquée dans la source quand elle est disponible. Les boutons de lecture et les étapes permettent de naviguer dans le parcours.

Les diagrammes source et les dépendances décrivent l’architecture ou la configuration. Atlas ne relève pas de trafic réel. Un projet dépourvu de diagramme exploitable peut avoir des liens sur la carte sans proposer de parcours détaillé.

## Analyser avec Codex

Démarre `python3 serve.py --codex` depuis le dossier Atlas. Si nécessaire, connecte ton compte au CLI avec `codex login`. Garde le terminal ouvert et accède à [Atlas en local](http://127.0.0.1:18766/).

**Analyser avec Codex** accepte jusqu’à douze documents `.md`, `.txt` ou `.mmd`, dans la limite de 150 Ko au total dans l’interface. Atlas indique les fichiers sélectionnés avant l’envoi. Les propositions citent des extraits de ces documents et sont ajoutées à l’espace depuis lequel l’analyse a été lancée.

## Gérer les espaces

**Nouvel espace** ouvre une carte vide. Le sélecteur permet de retrouver les autres cartes. **Vider cet espace** retire la carte et les parcours de l’espace actif après confirmation. Les dossiers d’origine restent accessibles sur le disque.

La sauvegarde dépend du navigateur et de l’adresse utilisée. `Atlas.html` et l’adresse du serveur local ont chacun leur stockage. Si le navigateur affiche une erreur de connexion, ouvre le fichier autonome ou relance le serveur depuis ton terminal.

**Exporter** enregistre un fichier JSON avec la carte active, les relations, leurs sources et les parcours. Atlas ne propose pas encore de réimporter ce fichier.
