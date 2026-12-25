# StyleBot : assistant de retouche pour Lightroom Classic

Première version : **extraction et analyse, en lecture seule**. Elle lit les
retouches d'un photographe, décrit sa lumière et son style, puis propose des
réglages pour d'autres photos. Tout reste sur l'ordinateur.

Elle **n'applique encore rien dans Lightroom** : les propositions sont écrites
dans un fichier, pour juger la qualité avant de toucher à un catalogue.

## Installation sur Mac

Moteur (Python 3.10 ou plus récent), depuis le dossier `lightroom-bot/moteur` :

```bash
python3 --version
python3 -m venv .venv
source .venv/bin/activate
pip install .
```

Plugin : dans Lightroom Classic (11 ou plus récent), **Fichier > Gestionnaire de
modules externes > Ajouter**, puis choisir le dossier `StyleBot.lrplugin`.

## Utilisation

1. Dans la Bibliothèque, sélectionner les photos retouchées.
2. Ouvrir **Bibliothèque > Modules externes – Extras > Extraire les réglages…**
   et enregistrer, par exemple, `style.json`.
3. Dans le Terminal, avec l'environnement activé :

```bash
stylebot analyser style.json     # lumière, style, diversité des photos
stylebot tester style.json       # test à l'aveugle sur des séances non vues
stylebot entrainer style.json    # crée style.modele.json
stylebot proposer nouvelles.json # écrit lot.propositions.json
```

Les originaux doivent être accessibles (disque externe branché) : le moteur lit
les fichiers d'origine, car les aperçus de Lightroom sont déjà retouchés.

## Lire le test à l'aveugle

« Écart bot » doit être nettement plus petit que « Écart preset », qui
correspond à un réglage unique appliqué à toutes les photos. Si les deux sont
proches, le bot n'apporte rien sur ce curseur.

## Limites actuelles

- Jamais essayé dans un vrai Lightroom : le plugin est testé avec un faux SDK.
- Précision inconnue sur de vraies retouches : les tests utilisent des images
  fictives.
- Les seuils de lumière sont des valeurs de départ, à caler sur ses photos.
- Pas encore de détection des visages, de la peau, du flou ou des yeux fermés.
- Les masques sont comptés, mais leur contenu n'est pas appris.
- Le noir et blanc et les copies virtuelles sont écartés de l'apprentissage.
- RAW et JPEG ont chacun leur modèle, avec 20 photos au minimum.

## Confidentialité

Aucune connexion réseau pendant l'utilisation. L'extraction contient les chemins
des fichiers, qui peuvent inclure des noms de clients : ne pas la partager sans
vérifier. Les légendes, mots-clés et positions GPS ne sont pas exportés.

## Tests

```bash
pip install -e '.[dev]'
pytest
```
