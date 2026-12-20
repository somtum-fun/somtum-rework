# somtum-rework

PP rework preview, leaderboard diff and calculator for [somtum.fun](https://osu.somtum.fun) (`rework.somtum.fun`).

Shows Live PP, upcoming confirmed recalculations and community pull request proposals, filtered to each rework's supported gamemodes.

## Structure

- `reworks.json` — rework definitions (category, supported gamemodes, changelog, PR links and calculator parameters).
- `generate.py` — read-only MySQL (+ optional Pla-ra sidecar) snapshot generator writing static JSON to `web/api/`.
- `web/` — static frontend (`index.html`, `style.css`, `app.js`, self-hosted `echarts.min.js`).
- `deploy/Caddyfile.example` — Caddy static file server config.

## Running the generator

```sh
python3 generate.py \
  --db-cmd 'docker exec -i osu-web-db-1 mysql -uroot -p"$MYSQL_ROOT_PASSWORD"' \
  --plara-url http://127.0.0.1:9100 \
  --site-host osu.somtum.fun \
  --inactive-days 180 \
  --out /srv/rework \
  --copy-web
```

## Proposing a rework

1. Open a PR in [somtum-fun/plara](https://github.com/somtum-fun/plara) (or the relevant calculator repo).
2. Add an entry to `reworks.json` with `"category": "community"` and its `supported_modes`.

## License

[MIT](LICENSE)
