# Guide de déploiement

Mise en ligne sur un serveur Linux avec Docker, en HTTPS.

## Prérequis

- Un serveur avec Docker et Docker Compose.
- Un nom de domaine qui pointe vers ce serveur.
- Les ports 80 et 443 ouverts.
- Un compte d'envoi d'e-mails (SMTP), **indispensable** : sans lui, les nouvelles entreprises ne peuvent pas confirmer leur adresse ni se connecter.

## Première installation

1. Copier le projet sur le serveur, sans `node_modules`, `.env` ni `server/dev-accounts.example.json`.
2. Créer un fichier `.env.prod` à la racine, avec des valeurs **différentes de celles du développement** :

   ```
   DOMAIN=livraison.exemple.fr
   DB_OWNER_PASSWORD=
   APP_DB_PASSWORD=
   JWT_SECRET=
   SMTP_URL=smtps://utilisateur:motdepasse@smtp.exemple.fr:465
   MAIL_FROM=Livraison <ne-pas-repondre@exemple.fr>
   ```

   Dans `SMTP_URL`, encoder les caractères spéciaux (`@` devient `%40`). Sans cette valeur, aucun e-mail n'est envoyé.

   Générer chaque secret avec `openssl rand -hex 24`.

3. Démarrer :

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```

4. Créer le super administrateur (mot de passe de 12 caractères minimum) :

   ```bash
   read -r -p "E-mail : " SUPER_ADMIN_EMAIL
   read -r -s -p "Mot de passe : " SUPER_ADMIN_PASSWORD
   export SUPER_ADMIN_EMAIL SUPER_ADMIN_PASSWORD
   docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm \
     -e SUPER_ADMIN_EMAIL -e SUPER_ADMIN_PASSWORD migrate node dist/db/create-super-admin.js
   unset SUPER_ADMIN_EMAIL SUPER_ADMIN_PASSWORD
   ```

5. Ouvrir `https://votre-domaine`, puis vérifier les tarifs dans « Plans ».

## Mise à jour

Faire d'abord une sauvegarde, puis relancer la commande de l'étape 3. Les nouvelles migrations sont appliquées automatiquement.

## Sauvegarde et restauration

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T db \
  pg_dump -U postgres -Fc livraison > sauvegarde-$(date +%F).dump
```

Restauration (remplace les données actuelles) :

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T db \
  pg_restore -U postgres -d livraison --clean --if-exists < sauvegarde-AAAA-MM-JJ.dump
```

Sur un serveur neuf, lancer d'abord l'étape 3 : la migration crée le rôle `app_user`, puis restaurer.

Copier les sauvegardes hors du serveur et tester une restauration de temps en temps.

## Avant d'ouvrir aux clients

- [ ] Secrets de production différents du développement.
- [ ] Aucun compte de démonstration.
- [ ] Inscrire une entreprise d'essai et vérifier la réception de l'e-mail de confirmation (et les courriers indésirables).
- [ ] Sauvegarde quotidienne planifiée.
- [ ] Surveillance de `https://votre-domaine/api/health`.
- [ ] Mentions légales et politique de confidentialité (l'application enregistre noms, téléphones et adresses).

## Fonctions non incluses

- Suppression automatique des inscriptions jamais confirmées.
- Paiement en ligne des abonnements.
- Envoi du numéro de suivi par SMS ou e-mail.
- Suivi de l'argent remis par les livreurs.
