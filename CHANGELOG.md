# Changelog

## Non publié — Pack graphique gpt-image-2

### Ajouté

- 82 visuels originaux générés avec gpt-image-2 : maîtres d’acteurs, fourgon, 16 décors cartographiques, 6 effets, 5 textures raccordables, 39 icônes et 7 bandeaux de panneaux ;
- pipeline réexécutable `generate_art_pack.py` / `build_art_pack.py` avec prompts versionnés ;
- module `src/art.js` (registre, cache d’images, balises d’icônes décoratives) et cache PWA de tout le pack ;
- lot 2 : 7 icônes d’actions, 6 icônes de rôles, 6 nouveaux portraits (12 au total), 3 illustrations de difficulté, 4 illustrations du tutoriel et une texture de brouillard animée ;
- lot 3 : bestiaire illustré des sept souches dans le journal, six icônes vitales (vie, endurance, infection, bruit, menace, infectés) dans la carte du survivant ;
- fournisseur **OpenStreetMap** sans clé, activé par défaut : tuiles OSM sous la couche tactique, géocodage Nominatim, lieux réels Overpass (avec miroirs), attribution ODbL visible, option dans les paramètres et section dans la politique de confidentialité ;
- lot 4 : six décors de rue (épaves, voiture brûlée, barricade, débris, tente, arbre mort) répartis de façon déterministe autour de la base, hors base et hors lieux, et quatre icônes d’état (saignement, entorse, fracture, fourgon) ;
- lot 5 : sept icônes d’interface (son actif/coupé, pause, reprise, paramètres, recherche, position) ; derniers glyphes remplacés par les icônes peintes (inventaire, badges de base, renseignements, historique des missions) ; épave du fourgon dessinée sur son lieu ;
- lot 6 : éclairage de nuit sur la carte (voile progressif au crépuscule et à l’aube, lampe orientée du survivant, halos chauds de la base, des avant-postes, des tirs et explosions), pluie peinte en deux nappes, éclair peint pendant l’orage, poussière derrière le sprint et le fourgon ; icône d’application peinte (192, 512, Apple), image de partage `og-cover.jpg` et balises Open Graph ;
- lot 7 : les infrastructures construites apparaissent autour de la base sur la carte (une tour de guet par niveau jusqu’à quatre, atelier, infirmerie, potager, générateur, radio) ; icônes d’application compressées en palette (512 px : 410 → 165 Ko) ;
- lot 8 : alertes majeures illustrées (vague, siège, nid, sauvetage, aube, alpha, balise, avant-postes, fourgon, recherche, transmissions), quatre nouvelles illustrations d’événement ; les messages courants restent sobres ;
- lot 9 : trois atlas de survivants non joueurs (garde, médecin, ouvrier ; repos 8 frames, marche 12 frames) ; les membres de la communauté patrouillent dans l’enceinte selon leur rôle, avec pauses naturelles, et disparaissent quand ils sont blessés ;
- lot 10 : pastille de mission flottante au-dessus des objectifs radio, vol de corbeaux d’ambiance (battement d’ailes, ombre au sol, de jour hors orage, désactivé en mouvement réduit), travelling lent de l’illustration du menu ;
- lot 11 : traces de pas et de pneus qui s’effacent en 22 s (jamais sauvegardées), yeux luisants des infectés la nuit (rouges pour l’alpha), gyrophares rouges tournants sur la base pendant une vague, écran de démarrage illustré ;
- lot 30 : **rendu HDR** de la vue immersive WebGL : scène hors écran (demi-flottants, sinon 8 bits ×2), bloom à quart de résolution, courbe ACES en lumière linéaire, éblouissement du soleil masqué par les bâtiments, FXAA ; ombres douces PCSS (disque de Vogel tourné) ; brume volumétrique marchée dans la carte d'ombre (Henyey-Greenstein, densité selon la météo) ; cartes de normales et d'occlusion procédurales des façades, toits et du sol ; lumière de Fresnel ; reflets plans des bâtiments dans l'eau (passe miroir à mi-résolution) ; caustiques ; diffusion sous la surface des figurines et du feuillage à contre-jour ; lueur émissive des tenues ;
- lot 29 : **skins spéciaux et armes alternatives** : onglet Arsenal (catalogues `WEAPONS`, `MELEE_WEAPONS`, `SKINS`, déblocages déduits de l'état dans `src/arsenal.js`) ; pistolet-mitrailleur, fusil à pompe (cône de 35°, jusqu'à 3 infectés, 2 munitions), carabine (portée ×1,5), arbalète silencieuse (40 % de carreaux récupérés), machette ; touche `X` pour l'arme suivante, arme active affichée sur le bouton Tirer et utilisée par le tir automatique ; neuf tenues (teinte, lueur `emissive` transmise au rendu WebGL, filtre en 2D) ; `player.weapon`, `player.meleeWeapon` et `player.skin` normalisés par la migration ;
- lot 28 : **modèles 3D procéduraux** : toits à deux pans des maisons (tuiles ou ardoise, pignons), acrotères et équipements déterministes des toits-terrasses (pas au niveau de détail lointain), vitres réfléchissantes (Fresnel, éclat du soleil), fourgon avec pare-chocs, galerie et jerricans, épaves de voitures sur roues ;
- lot 27 : **eau réaliste** en vue immersive WebGL : masque de l'eau tiré des tuiles OSM avant étalonnage (mer et port compris) et des surfaces d'eau, vagues de gravité ancrées au monde selon le vent, clapot, reflet du ciel et des nuages (Fresnel de Schlick), reflet du soleil sous les ombres, écume des rives, ronds de pluie ; le décor 3D évite l'eau ;
- lot 26 : **streaming des bâtiments et niveaux de détail** : bâtiments OSM chargés par carrés de 700 m d'une grille fixe (`src/streaming.js`), du plus proche au plus lointain en anticipant la direction de marche, carrés lointains oubliés ; un maillage par carré, éliminé hors du champ de la caméra et du soleil, version allégée au-delà de 350 m ; envois au GPU étalés (deux carrés par image) ; cache Overpass porté à 64 zones ;
- lot 25 : **ombres portées et éclairage global** en vue immersive WebGL : carte d'ombre des volumes vue du soleil (ou de la lune), refaite seulement quand le soleil bouge ou que le survivant change de zone, filtrage PCF bilinéaire et fondu en bord de zone ; lumière rebondie du sol sur les façades et occlusion au pied des murs ;
- lot 24 : **ciel physique et nuages volumétriques** en vue immersive WebGL : diffusion Rayleigh/Mie et ozone (`src/atmosphere.js`), soleil réel selon l'heure et la latitude, lune et étoiles ; nuages en marche de rayon à mi-résolution, ancrés au monde, poussés par le vent, avec ombres portées sur le sol et les bâtiments ; couverture, épaisseur, brume et lumière pilotées par la météo avec transitions douces ; éclairs d'orage ; éclairage commun (soleil teinté + lumière du ciel) pour le sol, les volumes et les personnages ; brume à la couleur de l'horizon ;
- lot 23 : **décor de rue en volumes** en vue immersive WebGL : épaves rouillées et calcinées (caisse, habitacle aux vitres brisées), barrières de béton, tentes, sur 600 m autour du survivant ; les arbres morts se dressent comme les vrais arbres ; un décor qui tomberait dans un bâtiment réel est retiré ; seuls les débris restent peints au sol ;
- lot 22 : **réponses Overpass en cache local** (Cache API, 7 jours frais, 30 jours en secours si Overpass tombe, 16 zones au plus, centre arrondi à 100 m pour que tout un quartier partage la même requête) : un retour au même endroit charge bâtiments, sol et arbres sans réseau ; fond dallé sous toute la zone chargée, plus de noms de rues géants là où OSM ne décrit aucune surface ; politique de confidentialité mise à jour ;
- lot 21 : **avant-postes en volumes** en vue immersive (barricade de planches de 7 m ouverte au sud, sentinelle debout et alliée), potager de la base en trois bacs surélevés ; correction : sur les pentes, les balises des lieux se plantaient à côté de leur lieu (vue du sol décalée deux fois lors du calcul d'altitude) ;
- lot 20 : en vue immersive, les **survivants de la base** (garde, médecin, ouvrier) patrouillent debout avec trois nouvelles figurines peintes, sans yeux luisants ni chevron d'alerte ; le **fourgon** devient un volume 1:1 (caisse kaki, cabine vitrée, roues), garé à sa place ou sous le survivant qui conduit, orienté selon son cap ;
- lot 19 : **base en volumes 1:1** en vue immersive WebGL : palissade de pieux à 34 m (2,2 à 3,4 m selon le niveau, porte au sud, brèches quand elle passe sous 55 % de solidité), tours de guet sur pilotis aux diagonales (plus hautes à chaque niveau), conteneur de commandement, atelier, infirmerie, générateur et mât radio en tôle ondulée rouillée ; l'image floue de la base et des infrastructures n'est plus peinte au sol (elle reste en vue carte et sans WebGL) ; la base apparaît aussi sur le terrain hors ligne ;
- lot 18 : **balises 3D des lieux** en vue immersive (mât de 9 m, médaillon, nom et distance, sans chevauchement, cliquables même depuis le ciel ; dorées quand sélectionnées, pulsantes pour missions et nids, base visible au-delà de 60 m) ; clics et glisser posés sur le **vrai relief** (inversion exacte de la caméra drapée) ; chevron rouge au-dessus des infectés lointains ; sélectionner un lieu ne déplace plus la caméra immersive ;
- lot 17 : **sol réel** en vue immersive : voies OSM à leur largeur réelle avec trottoirs, bordures et marquage central, places piétonnes, parcs, bois, terrains, plages et eau texturés, emprises des bâtiments ; **vrais arbres** (isolés, alignements tous les 9 m, bois semés) debout à leur hauteur, ombrés, translucides entre la caméra et le survivant ; nouvelles textures herbe, dalles et eau, trois arbres peints (platane, pin parasol, arbre mort) ; grand sol renvoyé au GPU une image sur trois quand la vue ne bouge pas ;
- lot 16 : **échelle réelle** en vue immersive : figurines à leur taille (survivant 1,8 m au lieu d'environ 60 m), couche tactique (épaves, icônes, effets) ramenée en mètres, caméra rapprochée à 10 m du survivant, réglable de 4 à 140 m à la molette ou au pincement (le pincement zoome aussi la vue carte) ; sol haute définition autour du survivant ; façades détaillées (volets, appuis, vitrines, sans moiré au loin) ; seuls les murs qui cachent le survivant s'effacent ; nuit plus profonde et halo de base limité à l'enceinte ; miroir Overpass maps.mail.ru ajouté (kumi.systems et private.coffee renvoient des erreurs) ; la silhouette peinte de l'horizon laisse place aux vrais bâtiments ;
- lot 15 : **relief réel 1:1** et **bâtiments OSM 3D** en vue immersive (WebGL) : sol drapé sur les altitudes Terrarium avec ombrage, bâtiments extrudés à leur hauteur réelle (`height`, `min_height`, `building:levels`, hauteur typique sinon) avec fenêtres procédurales allumées la nuit, brouillard d’horizon, bâtiments proches translucides et silhouette fantôme du survivant masqué ; repli automatique sur la vue inclinée plate sans WebGL ; tuiles OSM chargées en CORS ;
- lot 14 : caméra immersive orientable autour du survivant (glisser dans le ciel, touches `Q`/`E`, boussole de retour au nord avec rotation douce, instantanée en mouvement réduit) : sol, tuiles OSM, sprites, lampe et traces pivotent ensemble, le ciel, le soleil et la silhouette du quartier défilent avec le regard ; clics et glisser restent exacts ; cache de tuiles agrandi sans doubler la mémoire (original libéré après étalonnage) ;
- lot 13 : **vue immersive** au choix (bouton 3D/2D, touche `C`) : sol incliné en perspective avec le survivant ancré en bas d’écran, ciel selon l’heure et la météo (dégradés jour, crépuscule, nuit, soleil, lune, étoiles, nuages peints qui dérivent, éclairs), silhouette lointaine du quartier en parallaxe, survivant (dos ou face selon la direction) et sept souches debout avec marche animée, ombres, barres de vie et yeux luisants la nuit ; clics, glisser et molette restent exacts sur le plan incliné ; fond de carte mis en cache (tuiles OSM étalonnées une fois), ce qui accélère aussi la vue carte ;
- lot 12 : voile rouge de blessure (permanent sous 35 % de vie, éclair à chaque coup, pulsation critique coupée en mouvement réduit, jamais sur les mentions Google), anneau de progression de fouille avec balayage de lampe, sentinelle animée sur chaque avant-poste ;
- `worldSource` `hybrid-openstreetmap` et conservation des lieux `source: "openstreetmap"` à la migration.

### Modifié

- zoom d’ouverture d’une partie rapproché (20) et taille des sprites indexée plus fortement sur le zoom ;
- animations fluides : rig procédural sur un maître unique, 8 à 14 frames par cycle, rotation continue et cap lissé à la place des huit directions ;
- lieux, base, pièges, balise, nids et avant-postes dessinés avec leurs décors ; tirs, crachats, impacts, explosions et cadavres avec des effets peints ;
- terrain de secours texturé (sol, routes, toits, gravats) ancré au monde ;
- icônes peintes dans les ressources, la météo, les lieux, les infrastructures, recettes, recherches et missions ; bandeau illustré dans chaque panneau.

## 2.2.0 — 2026-07-30 — Tactical Animation Atlases

### Ajouté

- neuf sources maîtres originales générées avec le mode ImageGen intégré d’OpenAI ;
- plaques OpenAI de neuf poses articulées par acteur biologique, puis atlas PNG transparents pour le joueur, les sept familles d’infectés et le fourgon ;
- clips complets de repos, déplacement, sprint, tir, mêlée, attaque, blessure, mort, cri, crachat, conduite et immobilisation ;
- huit directions discrètes pour les acteurs biologiques et rotation continue du fourgon orthographique ;
- catalogue, préchargement asynchrone, sampling direction-major et fallback vectoriel ;
- événements visuels transitoires identifiés par acteur, sans persistance et sans consommation du RNG de gameplay ;
- cadavres temporaires capables de terminer leur animation après le retrait des infectés du moteur ;
- horloge d’animation issue des pas `dt`, mise à l’échelle selon le zoom et poses adaptées à la réduction des mouvements ;
- manifeste d’atlas, pipeline Pillow réexécutable à partir des maîtres externes, tests du format et cache complet dans le shell PWA.

### Vérifié

- absence de chroma visible, de RGB caché sous l’alpha, de cellule hors texture et de fichier supérieur à 1 Mo ;
- dimensions maximales limitées à 4 096 px et paquet complet de poses articulées inférieur à 6 Mo ;
- anciens rendus vectoriels conservés lorsque les images ne sont pas disponibles ;
- animations et actions contrôlées en 1 440 × 1 000 et 390 × 844, y compris hors ligne et avec réduction des mouvements ;
- région de ressources horizontale rendue accessible au clavier et audit axe-core WCAG 2 A/AA sans violation.

## 2.1.0 — 2026-07-30 — Original Visual Pack

### Ajouté

- onze illustrations originales générées avec le mode ImageGen intégré d’OpenAI ;
- scène d’ouverture, poste radio, six portraits civils, fourgon, défaite et évacuation ;
- attribution déterministe des portraits par identifiant, sans modifier les sauvegardes ;
- chargement léger, recadrages responsive et textes HTML conservés pour l’accessibilité ;
- mise en cache des images dans le shell PWA et validation automatisée de chaque fichier.

### Direction artistique

- survie contemporaine semi-réaliste dans un secteur européen ou méditerranéen anonyme ;
- palette charbon/olive, signaux vert lime et éclairage rouge réservé à la défaite ;
- aucun logo, marque, texte lisible, gore, fichier officiel ou référence de franchise.

## 2.0.1 — 2026-07-28 — Production Hardening

### Corrigé

- terrain procédural préservé sous la couche tactique ;
- tir, mêlée et autofire utilisables pendant les fouilles et assauts de nid ;
- défenseurs de lieu persistants, associés à leur objectif et non dupliqués après annulation ;
- récupération renouvelable de métal et carburant après les vagues ;
- vague nocturne active non remplacée au changement de jour ;
- position et stationnement du fourgon persistants, sans téléportation ;
- fourgon garé visible à sa vraie position, distance et trajet de retour disponibles ;
- siège final sans nouvelles apparitions, victoire seulement après toutes les signatures et après contrôle des états létaux ;
- saturation de la population infectée sans défenseurs fantômes ni objectif gratuit ;
- sprint relâché de façon fiable pendant la pause et tutoriel impossible à reprendre derrière sa modale ;
- rôles désactivés pour les survivants blessés ou démoralisés et soins autonomes du groupe ;
- sauvegarde immédiate aux fins de partie et victoires ;
- import et migration bornés contre les identifiants dupliqués, valeurs invalides, collections excessives et contenu HTML ;
- valeurs de vague et temporisateurs bornés, consommation du générateur calculée sans boucle excessive ;
- sauvegardes principale, secondaire et importées nettoyées des descriptions Google résiduelles ;
- restauration des effets dérivés des infrastructures après migration ;
- gestion fiable des changements et refus d’authentification de clé Google ;
- focus, modales, navigation mobile, zones tactiles et annonces accessibles.

### Production et conformité

- requêtes Places limitées aux champs `id` et `location` ;
- contenu descriptif Google exclu des sauvegardes et coordonnées limitées à 30 jours ;
- consentement explicite avant la demande de géolocalisation ;
- pages publiques de confidentialité et de conditions d’utilisation ;
- cache PWA versionné au build avec revalidation attachée à l’événement ;
- scripts Node multiplateformes, TypeScript verrouillé et CI Ubuntu/Windows ;
- en-têtes de sécurité Vercel.

## 2.0.0 — 2026-07-28 — Community & Evacuation

### Dix mises à jour majeures

1. météo dynamique avec modificateurs de simulation ;
2. blessures, saignement, infection, kits et antidotes ;
3. communauté de survivants et six rôles fonctionnels ;
4. arbre de recherche avec huit technologies et prérequis ;
5. artisanat, inventaire, pièges et kits de réparation ;
6. missions radio dynamiques avec échéances et récompenses ;
7. nids infectés, cracheurs, blindés et Alpha de la horde ;
8. avant-postes producteurs étendant la couverture ;
9. fourgon d’expédition réparable, motorisé et destructible ;
10. campagne d’évacuation, balise, siège final et écran de victoire.

### Ajouté

- onglets Survivants, Atelier, Recherche et Missions ;
- neuvième ressource : renseignements ;
- compteurs de missions, nids, boss et progression de campagne ;
- effets météo sur la carte et le HUD ;
- migration complète du schéma de sauvegarde 1.x vers 2.0 ;
- sauvegarde secondaire avant migration et récupération après corruption ;
- audit TypeScript `checkJs` sans émission ;
- tests du renderer, de la migration, des dix systèmes et d’une simulation de six jours ;
- vérification visuelle ordinateur et mobile.

### Corrigé

- compteur des lieux Google basé sur les lieux effectivement acceptés, pas sur les résultats bruts ;
- catégories Places remplacées par des types actuels compatibles avec Nearby Search ;
- géocodage chargé via la bibliothèque `geocoding` ;
- collision de sélecteur entre les boutons Antidote du HUD et de l’atelier ;
- interruption du renderer par un second appel de véhicule inexistant ;
- soin désormais capable de stopper un saignement même à santé maximale ;
- commandes sprint et tir automatique bloquées pendant la pause ou après la fin de partie ;
- propriétés dynamiques de l’adaptateur Google déclarées et contrôlées ;
- suppression des doubles traitements de données de lieu.

### Qualité

- 48 tests automatisés réussis ;
- syntaxe JavaScript validée ;
- audit `checkJs` validé ;
- build statique et PWA validés ;
- simulation de six jours sans fuite de collections ni valeur non finie ;
- rendu contrôlé en 1440 × 1000 et 390 × 844 sans débordement horizontal ni erreur de page.

## 1.1.0 — 2026-07-28 — Lieux réels Google Places

### Ajouté

- Nearby Search via `Place.searchNearby()` ;
- conversion des pharmacies, hôpitaux, commissariats, stations-service, commerces, écoles, entrepôts, logements et hôtels en objectifs d’exploration ;
- conservation du nom, de l’adresse, de l’identifiant, du type et du lien Google Maps ;
- monde hybride complété automatiquement par des lieux procéduraux ;
- filtrage des doublons, des emplacements trop proches et des résultats hors zone ;
- indication **Lieu réel** dans l’interface ;
- tests de normalisation et de génération hybride.

## 1.0.0 — 2026-07-28 — Première version jouable

### Ajouté

- sélection mondiale du point de départ ;
- Google Maps satellite avec couche tactique canvas ;
- terrain procédural de secours ;
- déplacement, sprint, tir, mêlée, soins et tir automatique ;
- quatre familles initiales de zombies ;
- cycle jour/nuit et vagues nocturnes ;
- dix familles de lieux à fouiller ;
- huit ressources initiales ;
- sept infrastructures sur trois niveaux ;
- trois difficultés ;
- sauvegarde locale, import/export et autosave ;
- PWA, sons procéduraux et interface responsive ;
- build statique et configuration Vercel.
