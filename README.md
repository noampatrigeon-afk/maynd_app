# MAYND — application

Prototype complet de l'application MAYND : développement personnel et performance mentale,
en trois couches (MIA, quinze accompagnants, supervision par un professionnel référent certifié).

Écrit en HTML, CSS et JavaScript natif. Le client Supabase est chargé à la demande depuis esm.sh
pour la connexion par courriel. Le livrable reste un fichier unique : `dist/index.html`.

---

## Démarrer

```bash
npm install      # uniquement jsdom, pour les tests
npm run build    # assemble src/ -> dist/index.html
npm start        # assemble puis sert sur http://localhost:5173
npm test         # assemble puis lance les 33 suites
```

Sans Node, `dist/index.html` s'ouvre directement dans un navigateur.

---

## Arborescence

```
src/
  index.html                     squelette : balisage, écrans, feuilles
  styles/     10 fichiers        assemblés dans l'ordre alphabétique
  scripts/    41 fichiers        assemblés dans l'ordre alphabétique
supabase/
  functions/ai-chat/             relais serveur DeepSeek/Anthropic
  migrations/                    compteur de quota côté serveur
build.mjs                        concatène src/ dans dist/index.html
serve.mjs                        serveur local
dist/index.html                  livrable autonome (généré, versionné)
tests/                           15 suites jsdom + lanceur
docs/                            architecture et dette technique
```

## L'ordre des fichiers est significatif

`build.mjs` concatène les fichiers **dans l'ordre alphabétique**, et cet ordre est celui de
l'exécution. Il n'est pas cosmétique : plusieurs fonctions sont redéfinies ou enveloppées par
les couches suivantes, et **c'est la dernière version qui s'applique**.

Renuméroter un fichier, ou en déplacer un, change le comportement de l'application.
Après toute manipulation de ce type : `npm test`.

Tout est concaténé dans **un seul bloc `<script>`**, volontairement. Passer à des modules ES
séparés casserait la remontée des déclarations et donc les redéfinitions. Voir
`docs/architecture.md` avant d'y toucher.

---

## Ce que fait l'application

**Parcours d'inscription** — compte par mot de passe ou lien envoyé par courriel, connexion par
mot de passe ou lien, et réinitialisation par courriel. Le prénom et la personnalisation du
parcours suivent la création du compte. Le prénom et l’année de naissance sont conservés dans le
compte Supabase pour éviter de les redemander à chaque connexion. La déconnexion ferme la session
et efface les données locales de MAYND sur confirmation ; elle ne supprime pas le compte Supabase.
Certains écrans de démonstration plus anciens restent présents.

**Compte de test** — la personne peut créer son compte ou essayer d’abord. L’essai ouvre une
session Supabase anonyme, puis guide la personne : présentation, premier objectif, et enfin
discussion avec MIA. Après trois échanges, elle peut rattacher son adresse courriel au même compte
et garder son fil, avec un mot de passe ou un lien de connexion. Les limites restent cinq réponses
par jour et ne sont pas réinitialisées par cette conversion. Il faut autoriser les connexions
anonymes dans les réglages d’authentification Supabase. Les appels aux modèles passent par le relais
Supabase. Les conversations et le parcours restent enregistrés localement dans le navigateur :
n’y mets pas encore de données personnelles réelles.

**MIA et quinze accompagnants** — MIA répond en premier et oriente. Dix accompagnants inclus,
cinq exclusifs MAYND+. Chacun a sa couleur, sa fiche de présentation détaillée, et un calibrage
comportemental strict décrit dans `docs/architecture.md`.

**Deux questionnaires** — le profil psychologique (douze profils) et la recherche du cap
(neuf questions, moteur génératif local, quarante objectifs possibles, aucun appel réseau).

**Supervision** — feuille de route mensuelle signée, bilan, et quatre signaux déduits du parcours
réel : stagnation, blocage, désalignement, progression à consolider. Sans rendez-vous.

**Trois formules** — gratuit, MAYND, MAYND+. Le paywall intercepte les accompagnants verrouillés,
la limite de messages et le multi-accompagnants.

---

## Tests

33 suites jsdom, exécutées sur `dist/index.html`.
Chaque suite rejoue un parcours complet par de vrais clics : inscription écran par écran,
questionnaires, trois onglets, toutes les feuilles, puis balayage de tous les éléments cliquables.

```
npm test
```

Une suite échoue le plus souvent parce qu'une valeur a changé volontairement (une couleur, un
libellé). Vérifier d'abord si l'assertion est simplement périmée avant de suspecter un bug.

---

## Dette technique connue

Elle est documentée plutôt que masquée.

1. **Soixante et une fonctions sont redéfinies ou enveloppées.** Voir
   `docs/fonctions-redefinies.md`. Pour modifier un comportement, chercher la **dernière**
   occurrence. C'est le premier chantier de nettoyage à mener.
2. **Les couches sont chronologiques, pas thématiques.** Les fichiers `09` à `16` sont
   des passes successives sur les couleurs. Un regroupement par domaine est souhaitable, mais
   il faut d'abord supprimer les versions mortes.
3. **Le parcours et la supervision sont synchronisés au compte Supabase.** Cap, humeur, profil,
   objectifs, préférences d’accompagnants, dossier, alertes, feuille de route et bilans sont
   enregistrés dans une table protégée par des règles d’accès par compte. Applique la migration
   `20261028160000_maynd_user_state.sql` avant de tester. La synchronisation nécessite une session
   Supabase ; une session anonyme est liée au navigateur jusqu’à la création ou au rattachement d’un
   compte. Les conversations et clés d’IA restent locales. Ces données sont sensibles : ne les utilise
   pas avec de vrais testeurs avant validation juridique et hébergement adapté.
4. **Les données de conversation restent locales.** Les appels d’IA passent par la fonction
   Supabase `ai-chat`. Les secrets des fournisseurs restent dans Supabase. Le compteur serveur
   applique cinq réponses et dix analyses par jour ; ces limites ne donnent aucun droit payant.
   Le mode découverte utilise des sessions anonymes Supabase, à protéger par un contrôle contre les
   créations automatisées avant une bêta publique. N’utilise pas encore de données personnelles
   réelles avant la mise en place d’un stockage serveur protégé.

---

## Avant une mise en production

- Hébergement de santé requis pour les données, hébergeur souverain français recommandé
- Les appels au modèle doivent passer par un serveur, jamais depuis le navigateur
- Souscriptions via Stripe sur le domaine, pour éviter les commissions des magasins
- Aucun terme clinique, aucun titre réglementé : positionnement non médical à préserver
