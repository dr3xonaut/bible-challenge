# Bible Challenge

A weekly leaderboard friends join from an invite link, with no account. Static page in `site/`, data in Supabase.
Replaces the claude.ai artifact, where people outside the owner's organisation could not save ticks.

- `site/` – everything that is published. `config.js` holds the project URL and publishable key (public by design).
- `db/` – tables and access rules. Run `schema.sql`, then `002_study_songs.sql`, once on a new project. Never use the service key in `site/`.
- `dev/` – tests and local preview against an in-memory copy of the real schema.

```
npm install
npm test
npm run dev     # then open http://localhost:4173/#join=local-preview
```

## Access

Joining creates a random personal key, kept in that browser; the database stores only its hash.
The key is the person's sign-in, so a lost key cannot be recovered. The browser can only call the public functions,
and each acts on the key's owner. The first person to join an empty board is its owner and can edit the song list. Challenges and weekly limits are in both `site/week.js` and `db/schema.sql`: change both.

## Owner tasks (Supabase SQL editor)

```sql
select invite_code from private.settings;                         -- invite link: <site>/#join=<code>
update private.settings set invite_code = default;                -- cancel the old invite link
delete from private.members where lower(name) = lower('Name');    -- remove someone and their ticks
update private.members set is_owner = (lower(name) = lower('Name')); -- hand over the song list
```

## Third-party code

`site/vendor/three.js` is Three.js 0.188.0 (MIT), bundled with esbuild from only the exports `site/wraps.js` uses.
The wrap visuals are original. Study time loads YouTube's player only when someone starts music.
