# La communauté Gwerr, sur ton serveur

Un seul programme (Node 24) et une seule base (SQLite) : comptes par code e-mail, projets, extraits, signalements, vente par Stripe. Prévu pour un VPS OVH sous Debian ou Ubuntu, avec Docker. 1 Go de mémoire suffit ; compte 10 à 50 Mo de disque par projet publié.

## Mettre en ligne

1. **Le nom de domaine.** Dans l'espace client OVH, zone DNS : une entrée `A`, par exemple `communaute`, vers l'adresse IP du VPS.
2. **L'adresse e-mail** qui enverra les codes, par exemple `bonjour@ton-domaine.fr`, créée chez OVH. Active SPF et DKIM dans la zone DNS, sinon les codes finissent dans les indésirables.
3. **Docker sur le VPS**, une fois : suivre https://docs.docker.com/engine/install/ puis vérifier avec `docker compose version`.
4. **Le code** : copier ce dossier `server/` sur le VPS, par exemple `scp -r server debian@IP:gwerr-communaute`.
5. **Les réglages**, sur le VPS :

   ```
   cd gwerr-communaute
   cp .env.example .env
   nano .env          # domaine, e-mail
   chmod 600 .env
   docker compose up -d --build
   ```

   `https://communaute.ton-domaine.fr` doit répondre « Le serveur de la communauté Gwerr marche. ». Le certificat HTTPS se fait tout seul ; les ports 80 et 443 doivent être ouverts.
6. **Relier l'application** : écrire l'adresse dans `community.json`, à la racine du dépôt (`{ "url": "https://communaute.ton-domaine.fr" }`), puis `npm run installer`. L'application ne parlera qu'à cette adresse.

### Un autre site occupe déjà les ports 80 et 443

Lancer seulement `docker compose up -d --build gwerr`, et faire suivre le domaine depuis le nginx en place :

```
location / {
  proxy_pass http://127.0.0.1:8787;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_request_buffering off;
  client_max_body_size 60m;
  proxy_read_timeout 1200s;
}
```

Ne jamais exposer le port 8787 directement : le serveur fait confiance à l'adresse que lui donne le proxy.

## Ouvrir la vente

1. Un compte Stripe, avec Connect activé.
2. Dans Stripe, un webhook vers `https://communaute.ton-domaine.fr/v1/stripe`, pour `checkout.session.completed`, `checkout.session.async_payment_succeeded` et `charge.refunded`, et pour les comptes connectés : `account.updated`. Les deux doivent avoir la même clé de signature : cocher « comptes connectés » sur la même destination si Stripe le propose, sinon voir plus bas.
3. `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` et `COMMISSION_PERCENT` dans `.env`, puis `docker compose up -d`. Deux destinations, deux clés : les mettre à la suite, séparées par une virgule.

Commencer avec les clés de test (`sk_test_…`). Vendre au public demande aussi des conditions de vente, des mentions légales et une entreprise déclarée.

## Au quotidien

```
docker compose exec gwerr node src/admin.ts signalements
docker compose exec gwerr node src/admin.ts bannir <projet>
docker compose exec gwerr node src/admin.ts remettre <projet>
docker compose exec gwerr node src/admin.ts effacer <e-mail>     # droit à l'effacement
docker compose exec gwerr node src/admin.ts chiffres
docker compose logs -f gwerr
```

**Mettre à jour** : recopier `server/`, puis `docker compose up -d --build`. Les données sont dans un volume à part.

**Sauvegarder.** Chaque jour, une copie de la base va dans `/data/sauvegardes` ; sept sont gardées. Elles sont sur le même disque, et les projets n'y sont pas : active aussi les sauvegardes du VPS chez OVH, ou copie le tout ailleurs :

```
docker compose cp gwerr:/data ./copie
```

## Comment c'est fait

- `src/app.ts` : chaque demande, et qui a le droit de quoi. `src/shop.ts` : Stripe. `src/db.ts` : la base. `src/admin.ts` : les commandes ci-dessus. `src/main.ts` : le démarrage.
- Le prix, l'acheteur et l'état du vendeur ne viennent jamais de l'application.
- Codes : 15 minutes, cinq essais. Seules les empreintes des codes et des sessions sont gardées. Le journal ne contient ni e-mail ni adresse IP.
- Par personne : 50 Mo par projet, 20 projets par jour, 2 Go en tout.
- Tests : `npm test` à la racine du dépôt (`server/test/`), sur une vraie base ; e-mail et Stripe sont imités.
- Sans Docker : `npm ci --omit=dev`, puis `node --env-file=.env src/main.ts` avec `PUBLIC_URL` et `DATA` en plus.
