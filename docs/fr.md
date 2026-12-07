# A Better Routeplanner (ABRP)

Cette intégration envoie l'état de votre voiture électrique à
[A Better Routeplanner](https://abetterrouteplanner.com) (ABRP), avec l'API
officielle de télémétrie « Live data » d'Iternio, la société derrière ABRP.
Vos itinéraires partent alors du vrai niveau de charge, et ABRP ajuste son plan
à la consommation du trajet.

Les valeurs viennent de vos autres intégrations Gladys (TeslaMate, Tesla,
Renault, une borne, un boîtier OBD…) : une scène Gladys les lit et les passe à
l'action **Envoyer les données de la voiture à ABRP**. Gladys ne permet pas à
une intégration de lire les appareils d'une autre : la scène fait le pont.

Développée sans clé d'API ABRP : vos retours sont les bienvenus sur
[GitHub](https://github.com/guim31/gladys-abrp/issues). Elle a été testée
contre un serveur local qui suit la documentation de l'API ; la réponse d'ABRP
à une mauvaise clé d'API a été vérifiée sur le vrai service.

## Ce qu'il faut

- Un compte ABRP, avec votre voiture dans l'appli ABRP.
- Une **clé d'API de télémétrie** : gratuite, Iternio la donne sur demande à
  contact@iternio.com (« Telemetry API key for the Gladys Assistant
  integration »).
- Le **jeton** de chaque voiture : dans l'appli ABRP, ouvrez les réglages de la
  voiture, puis **Live data**, choisissez **Generic** et copiez le jeton.
- Une intégration Gladys qui connaît le niveau de charge de la voiture.

## Mise en route

### 1. Configurer l'intégration

- **Clé d'API ABRP** : la clé de télémétrie d'Iternio.
- **Voiture 1** à **Voiture 3** : pour chaque voiture, un **Nom** (le nom de
  l'appareil dans Gladys) et son **Jeton ABRP**. La première voiture est
  obligatoire, les deux autres facultatives.
- **Unités** : les unités des valeurs que vos scènes passent (km, km/h et °C,
  ou miles, mph et °F). L'intégration les convertit pour ABRP.
- **Unité de puissance** : kW ou W. Pendant une charge, la puissance est
  envoyée en négatif, comme ABRP l'attend, même si votre borne l'indique en
  positif.
- **Langue des messages** : langue des noms d'appareils, des erreurs et des
  variables de scène.

**Tester la connexion** vérifie la clé et chaque jeton auprès d'ABRP, sans
envoyer de données.

### 2. Ajouter les voitures

Chaque voiture configurée apparaît dans l'onglet **Découverte** : ajoutez-la
pour voir ce qui a été envoyé et si cela a marché.

### 3. Créer la scène

Exemple avec TeslaMate (les noms de vos fonctionnalités peuvent différer) :

1. Déclencheur : **Changement d'état de l'appareil**, sur le niveau de batterie
   de la voiture. Ajoutez un second déclencheur sur sa position si vous voulez
   que la position suive en roulant.
2. Action **Récupérer le dernier état** des fonctionnalités à envoyer, dans un
   même groupe : niveau de batterie, position, charge, température
   extérieure…
3. Action **Envoyer les données de la voiture à ABRP** : choisissez la
   voiture, puis remplissez chaque champ avec la valeur lue juste avant, par
   exemple `{{0.0.last_value}}` pour le niveau de batterie. Une fonctionnalité
   texte (la position de TeslaMate) se lit avec `{{0.1.last_value_string}}`.

Un champ vide garde sa dernière valeur : une scène peut n'envoyer qu'une
partie des valeurs.

## Les appareils

Un appareil par voiture, avec :

- **Niveau de charge envoyé** : le dernier niveau de charge accepté par ABRP ;
- **Dernier envoi réussi** : 1 quand la dernière requête a marché, 0 sinon ;
- **Dernier envoi** : date et heure du dernier point accepté par ABRP ;
- **Dernière erreur** : l'heure et la raison du dernier refus.

## Règles d'envoi

- Rien n'est envoyé avant qu'un niveau de charge soit connu.
- Un point part quand le niveau de charge, la position, l'état de charge ou
  l'état garé change. Les autres valeurs (puissance, vitesse, température,
  odomètre, autonomie) partent avec lui.
- Jamais deux fois le même point.
- Une requête toutes les 10 secondes au plus en roulant (ou juste après un
  branchement, un débranchement, un stationnement ou un départ), toutes les
  5 minutes sinon. Une valeur arrivée entre-temps part au créneau suivant.
  L'intégration sait que la voiture roule par le champ **Garée (1/0)** (0) ou
  une **Vitesse** supérieure à zéro : sans l'un des deux, elle reste au rythme
  de 5 minutes.
- Après une réponse « Trop de requêtes », l'intégration attend le temps
  demandé par ABRP (une minute par défaut), puis envoie d'elle-même les
  dernières valeurs. Quand ABRP ne répond pas, elle réessaie au créneau
  suivant.

## Tableau de bord

Le widget **Données ABRP** montre, par voiture, le niveau de charge connu
d'ABRP (en direct) et l'heure du dernier envoi, ou l'erreur en rouge. Choisissez
une voiture dans ses réglages pour n'afficher qu'elle, et **Masquer** les
tuiles ou les lignes d'état si vous le souhaitez.

## Scènes

### Déclencheurs

**Échec de l'envoi à ABRP** : ABRP a refusé les données d'une voiture, ou ne
répond pas. Il se déclenche une fois par nouveau type d'erreur, pas à chaque
tentative. Filtres : la voiture et le type d'erreur (clé d'API refusée, jeton
refusé, trop de requêtes, ABRP ne répond pas, données refusées). Variables : la
voiture, le message d'erreur, le type d'erreur.

### Actions

**Envoyer les données de la voiture à ABRP** : champs **Voiture**,
**SoC (%)**, **Puissance**, **Vitesse**, **Position** (latitude et longitude,
`48.8566, 2.3522`), **En charge (1/0)**, **Garée (1/0)**, **Température
extérieure**, **Odomètre**, **Autonomie estimée**. Chaque champ accepte les
variables de scène. Sortie : **Envoyé maintenant** (faux quand les valeurs
sont gardées pour le créneau suivant ou n'ont pas changé). Une valeur
incomprise, une voiture sans niveau de charge ou un refus d'ABRP font échouer
l'action en rouge.

**Lire la prochaine recharge dans ABRP** : le niveau que la prochaine recharge
du plan ABRP actif doit atteindre. Sortie : **Charger jusqu'à (%)**, par
exemple pour la limite de charge de la voiture. Échoue en rouge quand le plan
ne prévoit pas de recharge.

## Dépannage

- **« Clé d'API refusée par ABRP »** : vérifiez la clé d'Iternio. Ce n'est pas
  le jeton de la voiture.
- **« Jeton de la voiture refusé par ABRP »** : recopiez le jeton Generic
  depuis l'appli ABRP ; un nouveau jeton remplace l'ancien.
- **« Aucun niveau de charge connu »** : la scène doit remplir le champ SoC au
  moins une fois, puis après tout redémarrage de plus de 30 minutes.
- **« Valeur incomprise »** : le message liste les champs. Une variable qui
  pointe vers une fonctionnalité sans valeur arrive vide et est simplement
  ignorée.
- **La position ne bouge pas dans ABRP** : la scène doit aussi tourner quand la
  position change (second déclencheur), pas seulement sur le niveau de charge.

## Limites

- Trois voitures au plus par installation.
- Les données ne sont jamais plus fraîches que les valeurs reçues par Gladys :
  ABRP demande un point toutes les 5 à 10 secondes en roulant, ce que peu
  d'intégrations Gladys fournissent.
- L'indicateur de charge rapide, la température de la batterie et la pression
  des pneus ne sont pas envoyés (Gladys limite une action à 10 champs).
- Les valeurs gardées entre deux scènes (30 dernières minutes) restent dans
  `/data`, sur le serveur Gladys. La position part sur les serveurs d'Iternio,
  comme avec toute source de données en direct d'ABRP.
- Sans lien avec Iternio ni A Better Routeplanner.
