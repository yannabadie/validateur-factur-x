# Validateur Factur-X (EN 16931 + règles France 2026–2027)

Outil gratuit et open-source de pré-contrôle de factures électroniques **Factur-X** (norme européenne **EN 16931** / UN/CEFACT CII D16B, version **Factur-X 1.09.2** et règles françaises 2026–2027).

**Site en ligne :** https://yannabadie.github.io/validateur-factur-x/

## Confidentialité et fonctionnement 100 % local

- **Aucun envoi réseau** : vos fichiers `.xml` et `.pdf` sont analysés intégralement dans votre navigateur. Aucune donnée comptable ne quitte votre poste.
- **Zéro dépendance externe** : aucun CDN, aucune police distante, aucun traceur ni cookie tiers.
- **Extraction PDF native** : lecture locale du flux XML embarqué (`factur-x.xml` ou `zugferd-invoice.xml`) avec décompression `/FlateDecode` via l'API standard `DecompressionStream` du navigateur.

## Contrôles effectués

- **Sécurité XML** : rejet immédiat des déclarations `<!DOCTYPE` et `<!ENTITY` (protection anti-XXE).
- **Profil Factur-X** : détection automatique (`MINIMUM`, `BASIC WL`, `BASIC`, `EN 16931`, `EXTENDED`) à partir de `BT-24`.
- **Identifiants obligatoires** : numéro de facture (`BT-1`), date au format `102` (`BT-2`), code type (`BT-3` : `380`, `381`, `386`), devise (`BT-5`), vendeur (`BT-27`), SIREN vendeur 9 chiffres Luhn (`BT-30`), clé de TVA intracommunautaire française (`BT-31`), acheteur (`BT-44`) et SIREN acheteur B2B France (`BT-47`).
- **Cohérence arithmétique (tolérance 0,01 €)** : somme des lignes (`BR-CO-10`), base HT (`BR-CO-13`), total TVA (`BR-CO-14`), total TTC (`BR-CO-15`) et net à payer (`BR-CO-16`).
- **Exonération & franchise en base de TVA** : contrôle générique EN 16931 `BR-E-10` pour la catégorie `E` (TVA `0,00`, taux `0`, motif ou code d'exonération) et contrôle spécifique franchise en base (`art. 293 B du CGI` : `CategoryCode = E`, TVA `0,00`, `VATEX-FR-FRANCHISE`).
- **Points de vigilance mentions françaises 2026–2027** : indemnité forfaitaire de recouvrement de 40 € (`art. D. 441-5 C. com.`), pénalités de retard et nature de l'opération.

## Repères légaux inclus

- Calendrier officiel de la réforme (**1er septembre 2026** : réception obligatoire en vigueur pour toutes les entreprises assujetties à la TVA + émission GE/ETI ; **1er septembre 2027** : émission structurée + *e-reporting* PME, TPE et micro-entreprises — Loi de finances pour 2024, art. 91).
- Sanctions encourues (`15 €` par mention manquante ou inexacte, CGI art. 1737 II ; `50 €` par facture non émise au format structuré, LFI 2026 art. 123).
- Panorama neutre des principales Plateformes Agréées (ex-PDP) et outils de facturation pour TPE, PME et indépendants.

## Utilisation locale

Ouvrir directement `index.html` dans un navigateur moderne ou servir le dossier avec n'importe quel serveur HTTP statique :

```bash
python3 -m http.server 8080
```

## Licence

Distribué sous licence **MIT** — voir [LICENSE](./LICENSE).
Copyright (c) 2026 Yann Abadie.
