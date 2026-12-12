# Sécurité Supabase — à vérifier de ton côté (je n'ai pas accès à ton projet)

Ta clé `sb_publishable_…` est publique par conception : la vraie protection, ce sont les règles RLS (Row Level Security).

## 1. Tables sans RLS (doit renvoyer 0 ligne)
select schemaname, tablename from pg_tables
where schemaname = 'public' and rowsecurity = false;

## 2. Voir les règles existantes
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies where schemaname = 'public' order by tablename;

## 3. Modèle de règle (adapte `projects` / `owner_id`)
alter table public.projects enable row level security;
create policy "lecture propriétaire" on public.projects
  for select using (auth.uid() = owner_id);
create policy "écriture propriétaire" on public.projects
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

## 4. À éviter
- `using (true)` sur une table contenant des données privées
- la clé `service_role` dans un fichier HTML (jamais côté navigateur)
- Storage : vérifier que les buckets privés ne sont pas « public »

## 5. Optionnel : Content-Security-Policy
À poser en en-tête HTTP chez ton hébergeur (pas en <meta>), après test : limiter script-src à
'self' + cdn.jsdelivr.net + unpkg.com + cdnjs.cloudflare.com, et connect-src à ton domaine Supabase (https + wss).
