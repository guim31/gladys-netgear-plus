# Switchs NETGEAR Plus

Suit vos **switchs NETGEAR Plus** (Smart Managed Plus, autrefois ProSAFE
Plus) sur votre réseau local, par leur interface web : le lien et le trafic de
chaque port, la puissance délivrée par chaque port PoE et, si vous l'autorisez,
le PoE d'un port allumé, coupé ou redémarré.

> **Développée sans le matériel : vos retours sont les bienvenus.**
> L'intégration a été testée contre un faux switch qui sert des pages
> capturées sur de vrais switchs (projet py-netgear-plus), pas contre un vrai
> switch. Signalez ce que vous constatez dans les
> [issues](https://github.com/guim31/gladys-netgear-plus/issues) ou sur le
> forum Gladys.

Cette intégration n'est pas affiliée à NETGEAR.

## Ce qu'il vous faut

- Gladys Assistant 5.2.0 ou plus récent.
- Un ou plusieurs switchs NETGEAR Plus des deux familles de firmware prises
  en charge :
  - la famille « cgi » : GS305EP, GS305EPP, GS308EP, GS308EPP, GS108Ev4,
    GS308Ev4 ;
  - la famille « iss » : GS316EP, GS316EPP (sans doute aussi le MS108EUP).
- Le mot de passe de leur interface web (imprimé sous le switch tant que vous
  ne l'avez pas changé), et une adresse fixe pour chaque switch dans votre box.

Les anciens firmwares (GS105E, GS108Ev3, GS308E jusqu'à la v3, pages `*.htm`),
la famille JGS516PE/JGS524 et les MS305E/MS308E (API JSON) ne sont pas pris en
charge : le test de connexion le dit.

## Mise en place

### La configuration

- **Adresses des switchs** : les adresses IP des switchs, séparées par des
  virgules (`192.168.1.20, 192.168.1.21`). En HTTP, port 80 sauf si vous en
  tapez un autre (`192.168.1.20:8080`).
- **Mot de passe** : le mot de passe de l'interface web de ces switchs.
- **Adresses des switchs (2)** et **Mot de passe (2)** : facultatifs, un
  second groupe de switchs avec un autre mot de passe.
- **Intervalle de rafraîchissement** : la fréquence de lecture de chaque
  switch, 1 minute par défaut.
- **Autoriser la commande du PoE** : décoché par défaut. Coché, Gladys peut
  allumer ou couper le PoE d'un port et redémarrer un port : une caméra ou une
  borne Wi-Fi alimentée par le switch perd son alimentation. Décochez-le pour
  rester en lecture seule.
- **Langue des noms** : la langue des noms de fonctionnalités, fixés à l'ajout
  d'un switch dans Gladys.

Utilisez ensuite **Tester la connexion** : elle se reconnecte à chaque switch
et donne, pour chacun, son modèle, son firmware et ses ports actifs, ou ce qui
ne va pas.

### Ajouter les switchs

Chaque switch qui répond apparaît dans l'onglet **Découverte** de
l'intégration. Ajoutez-le : ses fonctionnalités reçoivent leurs valeurs à la
lecture suivante.

## Les appareils

Un appareil par switch, nommé comme dans son interface web (ou d'après son
modèle). Il est identifié par son numéro de série : changer son adresse garde
son historique.

### Le switch

- **En ligne** : 1 tant que le switch répond.
- **Puissance PoE (totale)** : la puissance délivrée par tous les ports PoE,
  en watts.

### Les ports

Pour chaque port (les noms disent « Port 3 lien », « Port 3 vitesse »…) :

- **lien** : 1 quand un câble est branché et le lien établi ;
- **vitesse** : la vitesse du lien en Mbit/s, 0 sans lien ;
- **reçu** et **envoyé** : le trafic du port en Mbit/s, moyenné sur
  l'intervalle de rafraîchissement (d'après les compteurs d'octets de deux
  lectures) ;
- sur un port PoE, **PoE** : 1 quand son PoE est activé (un interrupteur
  utilisable seulement si la commande du PoE est autorisée), et **puissance
  PoE** : ce qu'il délivre, en watts.

Après avoir coché ou décoché **Autoriser la commande du PoE**, utilisez
**Mettre à jour** sur le switch dans l'onglet Découverte pour que les
fonctionnalités PoE suivent.

## Tableau de bord

Le widget **Switch NETGEAR** montre un switch (celui choisi dans ses réglages,
sinon le premier) : les ports actifs, la puissance PoE totale, puis une ligne
par port connecté avec sa vitesse et sa puissance PoE (« Tous les ports » dans
**Ports affichés** liste chaque port, 10 au plus). **Afficher la puissance
PoE** masque les chiffres du PoE. Quand la commande du PoE est autorisée, un
bouton **Redémarrer un port PoE** demande le port, puis une confirmation ;
**Afficher le bouton de redémarrage** le masque.

## Scènes

### Déclencheurs

- **Port de switch tombé** : un port qui avait un lien à la lecture précédente
  l'a perdu (câble débranché, appareil éteint ou planté). Filtres : le switch
  et le port, vides pour tous. Variables : le switch, le port et son nom. Une
  commande PoE de l'intégration ne le déclenche jamais pour son port, pendant
  quelques minutes.
- **Switch injoignable** : un switch ne répond plus, deux lectures de suite.
  Variables : le switch et la raison.
- **Switch de nouveau joignable** : il répond de nouveau, avec la durée de la
  coupure en minutes.

### Actions

Les deux sont refusées (la scène le note et continue) sauf si **Autoriser la
commande du PoE** est coché :

- **Allumer ou couper le PoE d'un port** : le switch, le numéro du port,
  allumé ou coupé.
- **Redémarrer un port PoE** : coupe le PoE du port un instant ; l'appareil
  qu'il alimente redémarre.

### Idées de scènes

- « Port de switch tombé » sur le port d'une caméra → une notification avec
  `{{triggerEvent.data.port_name}}`.
- Chaque nuit à 1 h, **Allumer ou couper le PoE d'un port** coupé sur le port
  d'une borne Wi-Fi, rallumé à 7 h.
- Une borne Wi-Fi ne répond plus au ping → **Redémarrer un port PoE**.

## Fréquence de lecture des switchs

À chaque intervalle, chaque switch est lu : sa page d'accueil, ses
statistiques de ports et, sur un modèle PoE, ses deux pages PoE. La session
est gardée entre deux lectures. Seules les valeurs qui changent sont envoyées
à Gladys.

## Dépannage

- **Mot de passe refusé par le switch** : vérifiez le mot de passe dans
  l'interface web du switch. Après un refus, l'intégration attend 5 minutes
  avant de réessayer (un switch peut verrouiller son interface après quelques
  échecs).
- **Trop de sessions ouvertes** : ces switchs gardent très peu de sessions.
  Déconnectez-vous de l'interface web dans votre navigateur, ou attendez que
  sa session expire.
- **Modèle ou firmware non pris en charge** : le switch répond, mais pas avec
  les pages des deux familles prises en charge (voir « Ce qu'il vous faut »).
- **Le switch ne répond pas à cette adresse** : vérifiez l'adresse, et que
  Gladys atteint le réseau du switch.
- Avec `LOG_LEVEL=debug`, les logs montrent chaque lecture.

## Limites

- L'interface web d'un switch NETGEAR Plus n'accepte qu'une session à la fois
  sur certains modèles : vous connecter depuis votre navigateur peut
  déconnecter l'intégration, et inversement. L'intégration se reconnecte à la
  lecture suivante.
- Le mot de passe circule sur votre réseau sous forme de hachage MD5, et la
  session en HTTP simple : c'est le fonctionnement du switch.
- Le trafic est une moyenne sur l'intervalle de rafraîchissement, pas une
  valeur instantanée.
- Ports, PoE et noms sont lus ; les VLAN, réglages de ports, LED et le
  redémarrage du switch ne sont pas gérés.
- Crédits : le protocole et les pages capturées viennent de
  [py-netgear-plus](https://github.com/foxey/py-netgear-plus) (Apache 2.0), la
  bibliothèque de l'intégration Home Assistant « NETGEAR Plus ».
